import { createContext } from 'react';
import localforage from 'localforage';

import type { FormIndexEntry, FormInstance, ControlInstance, InstanceIndexEntry, ProjectionRecord } from './types';

import { formStore, paramList } from './FormContext';
import { upsert } from './storeUtils';
import { migrateModelRows } from './migrateModelRows';
import { modelStore } from './ModelContext';
import { lookupStore } from './LookupContext';
import { dropLiveCopies } from '../_components/controllist/lookup/dropLiveCopies';
import { templateHasParam } from '../_components/controllist/models/templateHasParam';
import { SPELL_GROUPS, upgradeSpellcasting } from '../mods/5etools/upgradeSpellcasting';
import testInstance from './data/instances/testinstance.json';

const INDEX_KEY = 'index';

const seedInstances =
    [testInstance
    ] as unknown as FormInstance[];

const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'instances' });
const migrationBackups = localforage.createInstance({ name: 'oddwire.form', storeName: 'modelMigrationBackups' });

function compressDuplicates(instance: FormInstance): FormInstance
{
    const byParam = new Map<string, ControlInstance>();

    for (const control of instance.controls)
        byParam.set(control.param, control);

    if (byParam.size === instance.controls.length)
        return instance;

    return { ...instance, controls: [...byParam.values()] };
}

export type InstanceContextValue = {
    getInstance: (instanceId: string) => Promise<FormInstance | undefined>;
    list: (formId: string) => InstanceIndexEntry[];
    save: (instance: FormInstance) => Promise<string>;
    deleteInstance: (instanceId: string) => Promise<void>;
    deleteFormInstances: (formId: string) => Promise<void>;
    };

class InstanceStore implements InstanceContextValue
{
    initialised = false;
    index: InstanceIndexEntry[] = [];

    async initialise()
    {
        if (this.initialised)
            return;

        this.index = await storage.getItem<InstanceIndexEntry[]>(INDEX_KEY) ?? [];

        if (this.index.length === 0)
            for (const instance of seedInstances)
                await this.save(instance);

        this.initialised = true;
    }

    getInstance = async (instanceId: string): Promise<FormInstance | undefined> =>
    {
        const body = await storage.getItem<FormInstance>(instanceId);
        if (!body)
            return undefined;
        const form = body.formId ? await formStore.getForm(body.formId) : undefined;
        const migration = form?.modelRowMigration;
        let current = body;
        if (migration && migration.version === form?.version)
            current = await this.keepMigrated(instanceId, migration.version, current, migrateModelRows(current, migration));

        if (form)
        {
            await modelStore.resources.initialise();
            await modelStore.initialise();
            await lookupStore.initialise();
            const models = modelStore.get(form.formId);

            // Intent: a sheet's statblock template can update later than the app; regrouping before then would hide its spells
            const upgraded = upgradeSpellcasting(current);
            if (upgraded !== current && templateHasParam(form.controls, models, SPELL_GROUPS))
                current = await this.keepMigrated(instanceId, SPELL_GROUPS, current, upgraded);

            current = await this.keepMigrated(instanceId, 'liveCopies', current, dropLiveCopies(current, form.controls, models, lookupStore.get(form.formId)));
        }
        return compressDuplicates(current);
    };

    private keepMigrated = async (instanceId: string, step: string, body: FormInstance, migrated: FormInstance): Promise<FormInstance> =>
    {
        if (migrated === body)
            return body;

        const key = JSON.stringify([body.formId, step, instanceId]);
        if (!(await migrationBackups.getItem(key)))
            await migrationBackups.setItem(key, body);
        await storage.setItem(instanceId, migrated);
        return migrated;
    };

    list = (formId: string): InstanceIndexEntry[] =>
        this.index.filter(entry => entry.formId === formId);

    save = async (instance: FormInstance): Promise<string> =>
    {
        instance.instanceId ??= crypto.randomUUID();
        instance.dateModified = new Date().toISOString();

        const body = compressDuplicates(instance);

        await storage.setItem(instance.instanceId, body);
        await this.refreshIndex(body);

        return instance.instanceId;
    };

    deleteInstance = async (instanceId: string): Promise<void> =>
    {
        await storage.removeItem(instanceId);
        this.index = this.index.filter(entry => entry.instanceId !== instanceId);
        await storage.setItem(INDEX_KEY, this.index);
    };

    deleteFormInstances = async (formId: string): Promise<void> =>
    {
        const removed = this.index.filter(entry => entry.formId === formId);

        await Promise.all(removed.map(entry => storage.removeItem(entry.instanceId)));

        this.index = this.index.filter(entry => entry.formId !== formId);
        await storage.setItem(INDEX_KEY, this.index);
    };

    // Intent: called by FormStore when a form's displayParam changes — re-project every affected instance
    reindexForm = async (formId: string): Promise<void> =>
    {
        const affected = this.index.filter(entry => entry.formId === formId);

        for (const entry of affected)
        {
            const body = await storage.getItem<FormInstance>(entry.instanceId);
            if (body)
                await this.refreshIndex(body);
        }
    };

    private refreshIndex = async (instance: FormInstance): Promise<void> =>
    {
        const entry: InstanceIndexEntry =
            {instanceId: instance.instanceId as string
            ,formId: instance.formId
            ,dateModified: instance.dateModified
            ,...this.projectListFields(instance)
            };

        this.index = upsert(this.index, entry, e => e.instanceId === instance.instanceId);
        await storage.setItem(INDEX_KEY, this.index);
    };

    // Intent: display is a form concern — read displayParam off the form store (FK-style navigation)
    private projectListFields = (instance: FormInstance): Pick<InstanceIndexEntry, 'display' | 'thumbnail' | 'group' | 'filter' | 'order'> =>
    {
        const params = formStore.getProjectionParams(instance.formId ?? '');

        return {
            display: this.projectParams(instance, (params.displayParam ?? []).filter((param): param is string => typeof param === 'string'), params),
            thumbnail: params.thumbnailParam ? instance.controls.find(control => control.param === params.thumbnailParam)?.value : undefined,
            group: this.projectParams(instance, paramList(params.groupParam), params),
            filter: this.projectParams(instance, params.filterParam ?? [], params),
            order: this.projectParams(instance, paramList(params.orderParam), params)
        };
    };

    private projectParams = (instance: FormInstance, params: string[], form: Pick<FormIndexEntry, 'projectionLabels' | 'projectionDefaults'>): ProjectionRecord =>
    {
        const values: ProjectionRecord = {};

        for (const param of params)
            values[param] =
                {label: form.projectionLabels?.[param] ?? param
                ,value: instance.controls.find(control => control.param === param)?.value ?? form.projectionDefaults?.[param]
                };

        return values;
    };
}

export const instanceStore = new InstanceStore();

export const InstanceContext = createContext<InstanceContextValue>(instanceStore);
