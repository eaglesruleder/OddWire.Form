import type { ControlDef } from '../_components/controllist';
import { fillLookupSelection } from '../_components/controllist/lookup/fillLookupSelection';
import { nestedInstance, resolveModel, validateFormModels } from '../_components/controllist/models/resolveModel';
import type { ModelMap, ModelPath } from '../_components/controllist/models/resolveModel';
import type { BundledFormPackage } from '../settings/FormManager/formPackages';
import type { FormImageContextValue } from './FormImageContext';
import { InstanceEntity, mergeInstances } from './InstanceEntity';
import type { ModelStore } from './ModelContext';
import type { FormDefinition, FormInstance, LookupTable } from './types';
import { GLOBAL_SCOPE } from './types';
import { preparePackageAssets } from './preparePackageAssets';
import { requireFormScope } from './lookupKeys';
import { validateModelRowMigration } from './migrateModelRows';

type FormPackageInstaller = {
    replaceScope: (formId: string, tables: LookupTable[]) => Promise<void>;
    validateScope?: (formId: string, tables: LookupTable[]) => void;
    getTables?: (formId: string) => Record<string, LookupTable>;
    models: Pick<ModelStore, 'install' | 'get'>;
    saveForm: (form: FormDefinition) => Promise<string>;
    saveInstance: (instance: FormInstance) => Promise<string>;
    getInstance?: (instanceId: string) => Promise<FormInstance | undefined>;
    saveTemplate: (formId: string, fileName: string, type: string, blob: Blob) => Promise<void>;
    images: Pick<FormImageContextValue, 'saveImage'> & Partial<Pick<FormImageContextValue, 'getImage' | 'imagesFor' | 'deleteImage'>>;
    };

export async function installFormPackage(pkg: BundledFormPackage, installer: FormPackageInstaller): Promise<string>
{
    if (pkg.form.formId !== undefined)
        requireFormScope(pkg.form.formId);

    validateFormModels(pkg.form.controls);
    if (pkg.form.modelRowMigration)
        validateModelRowMigration(pkg.form.modelRowMigration, pkg.form.version);
    const formId = pkg.form.formId ?? crypto.randomUUID();
    installer.validateScope?.(formId, pkg.tables);
    const identified = { ...pkg, form: { ...pkg.form, formId } };
    const staged = await preparePackageAssets(identified, installer.images, installer.models.get(), installer.getTables?.(GLOBAL_SCOPE));
    return installer.models.install(formId, staged.pkg.models, () => installResources(staged.pkg, installer), staged.saveImages);
}

async function installResources(pkg: BundledFormPackage, installer: FormPackageInstaller): Promise<string>
{
    const { form } = pkg;
    const formId = await installer.saveForm(form);
    await installer.replaceScope(formId, pkg.tables);

    if (pkg.template)
        await installer.saveTemplate(formId, pkg.template.fileName, pkg.template.type, pkg.template.blob);

    const tables = installer.getTables?.(formId) ?? Object.fromEntries(pkg.tables.map(table => [table.tableName, table]));
    const models = installer.models.get(formId);
    await Promise.all(pkg.instances.map(async ({ fillLookupSelections, ...instance }) =>
    {
        if ((form.modelRowMigration || pkg.preserveSeedInstances) && instance.instanceId
            && (await installer.getInstance?.(instance.instanceId))?.formId === formId)
            return; // Intent: keep edits to originally bundled instances on a publishing or migration update.
        const seeded = fillLookupSelections === true ? resolveSeedLookups(instance, form.controls, tables, models, []) : instance;
        await installer.saveInstance({ ...seeded, formId });
    }));

    return formId;
}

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
