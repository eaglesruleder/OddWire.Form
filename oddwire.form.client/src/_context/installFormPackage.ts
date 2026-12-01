import type { CapturedImage, ControlDef } from '../_components/controllist';
import { captureImage } from '../_components/controllist/controls/captureImage';
import { fillLookupSelection } from '../_components/controllist/lookup/fillLookupSelection';
import type { BundledFormPackage } from '../settings/FormManager/formPackages';
import type { FormImageContextValue } from './FormImageContext';
import { FORM_DEFAULT_INSTANCE } from './FormImageContext';
import { InstanceEntity, mergeInstances } from './InstanceEntity';
import type { FormDefinition, FormInstance, LookupTable } from './types';
import { requireFormScope } from './lookupKeys';

type FormPackageInstaller = {
    replaceScope: (formId: string, tables: LookupTable[]) => Promise<void>;
    saveForm: (form: FormDefinition) => Promise<string>;
    saveInstance: (instance: FormInstance) => Promise<string>;
    saveTemplate: (formId: string, fileName: string, type: string, blob: Blob) => Promise<void>;
    images: Pick<FormImageContextValue, 'imagesFor' | 'deleteImage' | 'saveImage'>;
    };

export async function installFormPackage(pkg: BundledFormPackage, installer: FormPackageInstaller): Promise<string>
{
    if (pkg.form.formId !== undefined)
        requireFormScope(pkg.form.formId);

    const form = pkg.images.length > 0 ? await installImageDefaults(pkg, installer.images) : pkg.form;
    const formId = await installer.saveForm(form);
    await installer.replaceScope(formId, pkg.tables);

    if (pkg.template)
        await installer.saveTemplate(formId, pkg.template.fileName, pkg.template.type, pkg.template.blob);

    const tables = Object.fromEntries(pkg.tables.map(table => [table.tableName, table]));
    await Promise.all(pkg.instances.map(({ fillLookupSelections, ...instance }) => installer.saveInstance(
        { ...(fillLookupSelections === true ? resolveSeedLookups(instance, form.controls, tables) : instance), formId })));

    return formId;
}

// Intent: fill in definition order, then keep authored selections when an earlier fill resets a dependent control.
function resolveSeedLookups(instance: FormInstance, controls: ControlDef[], tables: Record<string, LookupTable>): FormInstance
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
                    walk(control.controls);
                    break;
                case 'looper':
                    if (Array.isArray(selected))
                        authored.setValue(control.param, 'value', selected.map(row => resolveSeedLookups(row, control.controls, tables)));
                    break;
            }
        }
    }

    walk(controls);
    return mergeInstances(filled.instance, authored.instance);
}

// Intent: store each bundled image blob as a form-default (shared, FORM_DEFAULT_INSTANCE-scoped) and return the form with
// those { id, thumbnail } values baked onto the matching image controls. Sweeps this form's prior defaults first so a
// reinstall/update replaces rather than orphans them.
async function installImageDefaults(pkg: BundledFormPackage, images: FormPackageInstaller['images']): Promise<FormDefinition>
{
    const prior = await images.imagesFor({ formId: pkg.form.formId, instanceId: FORM_DEFAULT_INSTANCE });
    await Promise.all(prior.map(record => images.deleteImage(record.id)));

    const defaults: Record<string, CapturedImage> = {};

    for (const image of pkg.images)
    {
        const data = await captureImage(image.blob, image.mime);
        const id = crypto.randomUUID();

        await images.saveImage(
            {id
            ,formId: pkg.form.formId
            ,instanceId: FORM_DEFAULT_INSTANCE
            ,param: image.param
            ,mime: data.mime
            ,w: data.w
            ,h: data.h
            ,blob: data.blob
            });

        defaults[image.param] = { id, thumbnail: data.thumbnail };
    }

    const form = structuredClone(pkg.form);
    applyImageDefaults(form.controls, defaults);
    return form;
}

// Intent: param is flat across the form, so set the default on any image control that matches, at any nesting depth.
// Recurse only into layout controls' child lists (a radio/dropdown's `controls` is an option list, not ControlDefs).
const LAYOUT_TYPES = new Set(['collapsible', 'tab', 'popup', 'looper']);

function applyImageDefaults(controls: ControlDef[], defaults: Record<string, CapturedImage>): void
{
    for (const control of controls)
    {
        if (control.type === 'image' && defaults[control.param])
            (control as { value: CapturedImage }).value = defaults[control.param];

        if (LAYOUT_TYPES.has(control.type) && Array.isArray((control as { controls?: ControlDef[] }).controls))
            applyImageDefaults((control as { controls: ControlDef[] }).controls, defaults);
    }
}
