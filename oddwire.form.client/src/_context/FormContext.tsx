import { createContext } from 'react';
import localforage from 'localforage';

import type { ControlDef } from '../_components/controllist';
import type { DisplayParam, FormDefinition, FormIndexEntry, ParamList } from './types';

import { instanceStore } from './InstanceContext';
import { lookupStore } from './LookupContext';
import { modelStore } from './ModelContext';
import { requireFormScope } from './lookupKeys';
import { formImageStore } from './formImageStore';
import { pdfTemplateStore } from './PdfTemplateContext';
import { packageResourceStore } from './PackageResourceStore';
import { fillSavedLookups, installFormPackage } from './installFormPackage';
import { completePackageSources } from './packageSources';
import { upsert } from './storeUtils';
import { loadFormPackage } from '../settings/FormManager/formPackages';
import aboutPackageUrl from './data/forms/about.zip?url';
import resumePackageUrl from './data/forms/resume.zip?url';
import characterSheetPackageUrl from '../mods/5etools/forms/character-sheet.zip?url';
import monsterCardPackageUrl from '../mods/5etools/forms/monster-card.zip?url';
import ootaSession1PackageUrl from '../mods/5etools/forms/oota-session1.zip?url';
import spellCardPackageUrl from '../mods/5etools/forms/spell-card.zip?url';

const INDEX_KEY = 'index';
const PENDING_DEFAULTS_KEY = 'pending-defaults';

// Intent: package urls carry a build hash, so a download still owed after an app update is remembered by name
const defaultPackages: Record<string, string> =
    {resume: resumePackageUrl
    ,about: aboutPackageUrl
    ,'monster-card': monsterCardPackageUrl
    ,'oota-session1': ootaSession1PackageUrl
    ,'spell-card': spellCardPackageUrl
    ,'character-sheet': characterSheetPackageUrl
    };

const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'forms' });

function sameParams(a?: string[], b?: string[]): boolean
{
    if (a === b)
        return true;

    if (!a || !b || a.length !== b.length)
        return false;

    return a.every((param, i) => param === b[i]);
}

export function paramList(value: ParamList | undefined): string[]
{
    if (!value)
        return [];

    return Array.isArray(value) ? value : [value];
}

function projectionParams(form: Pick<FormIndexEntry, 'displayParam' | 'thumbnailParam' | 'groupParam' | 'filterParam' | 'orderParam'>): string[]
{
    return [
        ...displayParams(form.displayParam),
        ...(form.thumbnailParam ? [form.thumbnailParam] : []),
        ...paramList(form.groupParam),
        ...(form.filterParam ?? []),
        ...paramList(form.orderParam)
    ];
}

function displayParams(value: DisplayParam[] | undefined): string[]
{
    return (value ?? []).filter((param): param is string => typeof param === 'string');
}

function sameLabels(a: Record<string, string> | undefined, b: Record<string, string>, params: string[]): boolean
{
    return params.every(param => a?.[param] === b[param]);
}

// Intent: the thumbnail has its own shared copy (thumbnailDefault), so its image data is not repeated here
function projectionDefaults(form: FormDefinition): Record<string, unknown>
{
    return Object.fromEntries(projectionParams({ ...form, thumbnailParam: undefined })
        .map(param => [param, controlDefault(form.controls, param)])
        .filter(([, value]) => value !== undefined));
}

export type FormContextValue = {
    getForm: (formId: string) => Promise<FormDefinition | undefined>;
    list: () => FormIndexEntry[];
    pendingDefaults?: string[];   // starter forms that could not be installed yet
    saveForm: (form: FormDefinition) => Promise<string>;
    restoreForm?: (formId: string, previous?: FormDefinition) => Promise<void>;
    deleteForm: (formId: string) => Promise<void>;
    };

class FormStore implements FormContextValue
{
    initialised = false;
    index: FormIndexEntry[] = [];
    pendingDefaults: string[] = [];

    private opening?: Promise<void>;

    async initialise()
    {
        if (this.initialised)
            return;
        this.opening ??= this.load().finally(() => { this.opening = undefined; });
        await this.opening;
    }

    private async load()
    {
        await packageResourceStore.initialise();
        await lookupStore.initialise();
        await modelStore.initialise();
        await formImageStore.initialise();
        this.index = await storage.getItem<FormIndexEntry[]>(INDEX_KEY) ?? [];
        await modelStore.migrateLegacy(new Set(this.index.map(entry => entry.formId)));

        const pending = await storage.getItem<string[]>(PENDING_DEFAULTS_KEY) ?? [];
        await this.installDefaults(this.index.length === 0 ? Object.keys(defaultPackages) : pending);

        this.initialised = true;
        void completePackageSources(packageResourceStore, this.fillSheets);
    }

    private fillSheets = async (formId: string): Promise<void> =>
    {
        const form = await this.getForm(formId);
        for (const entry of form ? instanceStore.list(formId) : [])
        {
            const instance = await instanceStore.getInstance(entry.instanceId);
            if (form && instance)
                await instanceStore.save(fillSavedLookups(instance, form.controls, lookupStore.get(formId), modelStore.get(formId)));
        }
    };

    getForm = async (formId: string): Promise<FormDefinition | undefined> =>
        await storage.getItem<FormDefinition>(formId) ?? undefined;

    list = (): FormIndexEntry[] =>
        this.index;

    getDisplayParam = (formId: string): DisplayParam[] =>
        this.index.find(entry => entry.formId === formId)?.displayParam ?? [];

    getProjectionParams = (formId: string): Pick<FormIndexEntry, 'displayParam' | 'thumbnailParam' | 'groupParam' | 'filterParam' | 'orderParam' | 'projectionLabels' | 'projectionDefaults'> =>
    {
        const entry = this.index.find(entry => entry.formId === formId);
        return {
            displayParam: entry?.displayParam,
            thumbnailParam: entry?.thumbnailParam,
            groupParam: entry?.groupParam,
            filterParam: entry?.filterParam,
            orderParam: entry?.orderParam,
            projectionLabels: entry?.projectionLabels,
            projectionDefaults: entry?.projectionDefaults
        };
    };

    saveForm = async (form: FormDefinition): Promise<string> =>
    {
        // Intent: identity lives on the object, not the storage key — key is derived from it
        form.formId ??= crypto.randomUUID();

        // Intent: forms are published elsewhere — persist dateModified as provided, never stamp it here
        // Intent: the prior displayParam is already cached in the index — no old-body load needed
        const prior = this.index.find(entry => entry.formId === form.formId);
        const projectedParams = projectionParams(form);
        const labels = controlLabels(form.controls);
        const projectionParamChanged = prior !== undefined
            && (!sameParams(projectionParams(prior), projectedParams) || !sameLabels(prior.projectionLabels, labels, projectedParams)
                || JSON.stringify(prior.projectionDefaults ?? {}) !== JSON.stringify(projectionDefaults(form)));

        await storage.setItem(form.formId, form);
        await this.refreshIndex(form, labels);

        // Intent: a changed displayParam, label or default invalidates every existing instance's cached display projection
        if (projectionParamChanged && instanceStore.list(form.formId).length > 0)
            await instanceStore.reindexForm(form.formId);

        return form.formId;
    };

    restoreForm = async (formId: string, previous?: FormDefinition): Promise<void> =>
    {
        if (previous)
        {
            await this.saveForm(previous);
            return;
        }
        await storage.removeItem(formId);
        const next = this.index.filter(entry => entry.formId !== formId);
        await storage.setItem(INDEX_KEY, next);
        this.index = next;
    };

    deleteForm = (formId: string): Promise<void> => packageResourceStore.run(async () =>
    {
        requireFormScope(formId);
        const prior = packageResourceStore.read();
        const previous = await this.getForm(formId);
        const next = { ...prior };
        delete next[formId];
        // Intent: remove legacy fallbacks before withdrawal so stale definitions cannot reappear.
        await lookupStore.deleteScope(formId);
        await modelStore.deleteLocal(formId);
        await packageResourceStore.write(next);
        try
        {
            await this.restoreForm(formId);
            await instanceStore.deleteFormInstances(formId);
        }
        catch (error)
        {
            const settled = await Promise.allSettled([
                packageResourceStore.write(prior),
                this.restoreForm(formId, previous),
            ]);
            const rollback = settled.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
            throw new AggregateError([error, ...rollback], rollback.length
                ? 'Form deletion failed and rollback was incomplete'
                : 'Form deletion failed; package registration was restored', { cause: error });
        }
    });

    // Intent: a starter form that fails to download must not block the app or the other forms. Each gets a second try now,
    // and whatever is still missing is retried on the next launch.
    private installDefaults = async (names: string[]): Promise<void> =>
    {
        const known = names.filter(name => Object.hasOwn(defaultPackages, name));
        this.pendingDefaults = known;
        if (known.length > 0)
            await storage.setItem(PENDING_DEFAULTS_KEY, known);

        for (const name of [...known, ...known])
        {
            if (!this.pendingDefaults.includes(name))
                continue;
            try
            {
                await this.installDefaultPackage(defaultPackages[name]);
            }
            catch (error)
            {
                console.warn(`Could not install the starter form "${name}"`, error);
                continue;
            }
            this.pendingDefaults = this.pendingDefaults.filter(entry => entry !== name);
            await storage.setItem(PENDING_DEFAULTS_KEY, this.pendingDefaults);
        }
    };

    private installDefaultPackage = async (url: string): Promise<void> =>
    {
        await installFormPackage(await loadFormPackage(url),
            {lookup: lookupStore
            ,models: modelStore
            ,saveForm: this.saveForm
            ,getForm: this.getForm
            ,restoreForm: this.restoreForm
            ,saveInstance: instanceStore.save
            ,getInstance: instanceStore.getInstance
            ,saveTemplate: pdfTemplateStore.saveTemplate
            ,images: formImageStore
            ,deferFetches: true   // the first launch must not wait on another site
            });
    };

    private refreshIndex = async (form: FormDefinition, labels = controlLabels(form.controls)): Promise<void> =>
    {
        const entry: FormIndexEntry =
            {formId: form.formId
            ,label: form.label
            ,version: form.version
            ,readonly: form.readonly
            ,displayParam: form.displayParam
            ,thumbnailParam: form.thumbnailParam
            ,thumbnailDefault: form.thumbnailParam ? controlDefault(form.controls, form.thumbnailParam) : undefined
            ,groupParam: form.groupParam
            ,filterParam: form.filterParam
            ,orderParam: form.orderParam
            ,projectionLabels: labels
            ,projectionDefaults: projectionDefaults(form)
            ,dateModified: form.dateModified
            };

        this.index = upsert(this.index, entry, e => e.formId === form.formId);
        await storage.setItem(INDEX_KEY, this.index);
    };
}

function controlLabels(controls: ControlDef[], labels: Record<string, string> = {}): Record<string, string>
{
    for (const control of controls)
    {
        labels[control.param] = control.label ?? labels[control.param] ?? control.param;

        if (control.type !== 'model' && 'controls' in control && Array.isArray(control.controls) && isControlDefs(control.controls))
            controlLabels(control.controls, labels);
    }

    return labels;
}

// Intent: the form-level default value for a param (first control that actually carries one, recursing layout children) —
// lets the landing fall back to a shared default thumbnail for instances that never overrode it
function controlDefault(controls: ControlDef[], param: string): unknown
{
    for (const control of controls)
    {
        if (control.param === param && control.value !== undefined)
            return control.value;

        if (control.type !== 'model' && 'controls' in control && Array.isArray(control.controls) && isControlDefs(control.controls))
        {
            const found = controlDefault(control.controls, param);
            if (found !== undefined)
                return found;
        }
    }

    return undefined;
}

function isControlDefs(controls: unknown[]): controls is ControlDef[]
{
    return controls.every(control =>
        typeof control === 'object'
        && control !== null
        && 'type' in control
        && 'param' in control);
}

export const formStore = new FormStore();

export const FormContext = createContext<FormContextValue>(formStore);
