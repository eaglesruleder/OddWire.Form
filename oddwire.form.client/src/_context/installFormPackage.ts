import type { ControlDef } from '../_components/controllist';
import { fillLookupSelection } from '../_components/controllist/lookup/fillLookupSelection';
import { nestedInstance, resolveModel, validateFormModels, validateModel } from '../_components/controllist/models/resolveModel';
import type { ModelMap, ModelPath } from '../_components/controllist/models/resolveModel';
import type { BundledFormPackage } from '../settings/FormManager/formPackages';
import type { FormImageContextValue } from './FormImageContext';
import { InstanceEntity, mergeInstances } from './InstanceEntity';
import type { ModelStore } from './ModelContext';
import type { FormDefinition, FormInstance, LookupTable } from './types';
import { GLOBAL_SCOPE } from './types';
import { preparePackageAssets } from './preparePackageAssets';
import { isSafeLookupKey, requireFormScope } from './lookupKeys';
import type { LookupContextValue } from './LookupContext';
import { emptyResources } from './PackageResourceStore';
import type { PackageRegistry, PackageResources, PackageSnapshot } from './PackageResourceStore';
import { definedColumns, validateLookupIdentity } from './lookupOverlay';
import { reportResourceDiagnostic, resolveResourceModels, resolveResourceTables, resourceLayers } from './resourceLayers';
import { validateModelRowMigration } from './migrateModelRows';
import { addFetchedTables } from './packageSources';

export type FormPackageInstaller = {
    lookup: Pick<LookupContextValue, 'listTables' | 'deleteScope'>;
    models: Pick<ModelStore, 'resources' | 'raw' | 'deleteLocal'>;
    saveForm: (form: FormDefinition) => Promise<string>;
    getForm?: (formId: string) => Promise<FormDefinition | undefined>;
    restoreForm?: (formId: string, previous?: FormDefinition) => Promise<void>;
    saveInstance: (instance: FormInstance) => Promise<string>;
    getInstance?: (instanceId: string) => Promise<FormInstance | undefined>;
    saveTemplate: (formId: string, fileName: string, type: string, blob: Blob) => Promise<void>;
    images: Pick<FormImageContextValue, 'saveImage'> & Partial<Pick<FormImageContextValue, 'getImage'>>;
    // Intent: install at once and leave fetched rows pending, for completePackageSources to finish in the background
    deferFetches?: boolean;
    };

export async function installFormPackage(source: BundledFormPackage, installer: FormPackageInstaller, preserveInstances = false): Promise<string>
{
    const formId = source.form.formId ?? crypto.randomUUID();
    await installer.models.resources.initialise();
    // Intent: fetch before joining the install queue, so a slow download never holds up other installs
    const { pkg, incomplete } = await addFetchedTables(source, installer.models.resources.read()[formId], !installer.deferFetches);
    return installer.models.resources.run(async () =>
    {
        requireFormScope(formId);
        validateFormModels(pkg.form.controls);
        if (pkg.form.modelRowMigration)
            validateModelRowMigration(pkg.form.modelRowMigration, pkg.form.version);
        const identified = { ...pkg, form: { ...pkg.form, formId } };
        const previous = installer.models.resources.read();
        const app = { tables: installer.lookup.listTables(GLOBAL_SCOPE), models: installer.models.raw(GLOBAL_SCOPE) };
        const draft = { ...previous, [formId]: snapshotOf(identified) };
        const views = validateCandidate(app, draft, formId);
        const staged = await preparePackageAssets(identified, installer.images, views);
        const next = { ...previous, [formId]: { ...snapshotOf(staged.pkg), ...(incomplete ? { pending: pkg.mods } : {}) } };
        const effective = validateCandidate(app, next, formId);
        const previousForm = await installer.getForm?.(formId);

        await staged.saveImages();
        await installer.models.resources.write(next);
        try
        {
            await installResources(staged.pkg, installer, effective.tables, effective.models, preserveInstances);
        }
        catch (error)
        {
            const rollback = await Promise.allSettled([
                installer.models.resources.write(previous),
                ...(installer.restoreForm ? [installer.restoreForm(formId, previousForm)] : []),
            ]);
            const failures = rollback.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
            if (failures.length)
                throw new AggregateError([error, ...failures], `Package installation failed and rollback was incomplete: ${errorMessage(error)}. Retry the install.`, { cause: error });
            throw new Error(`Package installation failed: ${errorMessage(error)}. Package registrations were restored. Template or instance writes may remain; retry the install.`, { cause: error });
        }

        // Intent: pre-upgrade local scopes are superseded by the complete snapshot. A failed cleanup remains masked.
        const cleanup = await Promise.allSettled([installer.lookup.deleteScope(formId), installer.models.deleteLocal(formId)]);
        if (cleanup.some(result => result.status === 'rejected'))
            reportResourceDiagnostic(`Could not discard superseded legacy scopes for "${formId}"`);
        return formId;
    });
}

function snapshotOf(pkg: BundledFormPackage): PackageSnapshot
{
    const stamp = new Date().toISOString();
    const prepare = ({ tables, models }: PackageResources): PackageResources => ({
        tables: tables.map(table => ({ ...table, lastUpdated: stamp,
            rows: table.mergeMode === 'overlay' ? table.rows.map(definedColumns) : table.rows })),
        models,
    });
    return {
        version: pkg.form.version,
        local: prepare(pkg),
        published: prepare(pkg.published ?? emptyResources),
    };
}

function validateCandidate(app: PackageResources, candidate: PackageRegistry, formId: string)
{
    const snapshot = candidate[formId];
    validateResourceEntries(snapshot.local ?? emptyResources);
    validateResourceEntries(snapshot.published);
    for (const table of snapshot.published.tables)
    {
        if (!table.primaryKey || (table.mergeMode !== undefined && table.mergeMode !== 'overlay'))
            throw new Error(`Published lookup "${table.tableName}" requires an explicit primary key and overlay semantics`);
        for (const [publisher, other] of Object.entries(candidate))
            if (publisher !== formId && other.published.tables.some(entry => entry.tableName === table.tableName && entry.primaryKey !== table.primaryKey))
                throw new Error(`Published lookup "${table.tableName}" conflicts with the primary key from "${publisher}"`);
    }

    const shared = resourceLayers(app, candidate);
    const own = shared.findIndex(layer => layer.publisher === formId);
    const layers = resourceLayers(app, candidate, formId);
    return {
        models: resolveResourceModels(layers, reportResourceDiagnostic),
        tables: resolveResourceTables(layers, { strict: formId }),
        localBase: resolveResourceTables(shared, { strict: formId }),
        publishedBase: resolveResourceTables(shared.slice(0, own)),
    };
}

function validateResourceEntries(resources: PackageResources): void
{
    const tableNames = new Set<string>();
    for (const table of resources.tables)
    {
        if (!isSafeLookupKey(table.tableName) || tableNames.has(table.tableName))
            throw new Error('Invalid or duplicate lookup table name');
        if (table.schema.some(control => control.type === 'model'))
            throw new Error('Models cannot be used as lookup table columns');
        validateLookupIdentity(table);
        tableNames.add(table.tableName);
    }
    const modelIds = new Set<string>();
    for (const model of resources.models)
    {
        validateModel(model);
        if (modelIds.has(model.modelId))
            throw new Error(`Duplicate model "${model.modelId}" in package scope`);
        modelIds.add(model.modelId);
    }
}

async function installResources(pkg: BundledFormPackage, installer: FormPackageInstaller, tables: Record<string, LookupTable>, models: ModelMap, preserveInstances: boolean): Promise<void>
{
    const { form } = pkg;
    const formId = await installer.saveForm(form);
    if (formId !== form.formId)
        throw new Error('Form identity changed while installing package resources');

    if (pkg.template)
        await installer.saveTemplate(formId, pkg.template.fileName, pkg.template.type, pkg.template.blob);

    // Intent: wait for each seed write so rollback cannot race a still-running save.
    for (const { fillLookupSelections, ...instance } of pkg.instances)
    {
        if ((form.modelRowMigration || pkg.preserveSeedInstances || preserveInstances || pkg.published?.tables.length || pkg.published?.models.length)
            && instance.instanceId && (await installer.getInstance?.(instance.instanceId))?.formId === formId)
            continue;
        const seeded = fillLookupSelections === true ? resolveSeedLookups(instance, form.controls, tables, models, []) : instance;
        await installer.saveInstance({ ...seeded, formId });
    }
}

function errorMessage(error: unknown): string
{
    return error instanceof Error ? error.message : String(error);
}

// Intent: the same fill for a saved sheet whose tables arrived after it did — only adds what the sheet does not hold
export const fillSavedLookups = (instance: FormInstance, controls: ControlDef[], tables: Record<string, LookupTable>, models: ModelMap): FormInstance =>
    resolveSeedLookups(instance, controls, tables, models, []);

// Intent: fill in definition order, then keep authored selections when an earlier fill resets a dependent control.
function resolveSeedLookups(instance: FormInstance, controls: ControlDef[], tables: Record<string, LookupTable>, models: ModelMap, path: ModelPath): FormInstance
{
    const authored = new InstanceEntity(instance);
    const filled = new InstanceEntity({ ...instance, controls: [] });

    function walk(defs: ControlDef[]): void
    {
        for (const control of defs)
        {
            const selected = authored.get(control.param)?.value;
            switch (control.type)
            {
                case 'dropdown':
                case 'radio':
                    // Intent: a live fill inside a model is read from the table at render, so a seed keeps only its key
                    if (path.length > 0 && typeof control.dbOptions === 'object' && control.dbOptions.fill === 'live')
                        break;
                    if (typeof selected === 'string' && selected !== '')
                        fillLookupSelection(control.dbOptions, tables, filled, selected);
                    break;
                case 'collapsible':
                case 'tab':
                case 'popup':
                case 'layoutColumn':
                    walk(control.controls);
                    break;
                case 'looper':
                    if (Array.isArray(selected))
                        authored.setValue(control.param, 'value', selected.map(row => resolveSeedLookups(nestedInstance(row), control.controls, tables, models, path)));
                    break;
                case 'model':
                    if (selected !== undefined)
                    {
                        const result = resolveModel(control, models, path);
                        if (result.controls)
                            authored.setValue(control.param, 'value', resolveSeedLookups(nestedInstance(selected), result.controls, tables, models, result.path));
                    }
                    break;
            }
        }
    }

    walk(controls);
    return mergeInstances(filled.instance, authored.instance);
}
