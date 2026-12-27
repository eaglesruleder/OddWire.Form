import { InstanceEntity } from '../../../_context/InstanceEntity';
import type { ControlInstance, FormInstance, LookupTable } from '../../../_context/types';
import type { ControlDef } from '../controls/controlTypes';
import { resolveModel } from '../models/resolveModel';
import type { ModelMap, ModelPath } from '../models/resolveModel';
import { liveDefaults } from './liveLookup';

type Db = Record<string, LookupTable>;

// Intent: sheets saved while a model still copied its lookup row hold every column. Once the template reads that row live,
// drop the values identical to it so the sheet keeps only its key and real edits. A row missing from the table is left whole.
export function dropLiveCopies(instance: FormInstance, controls: ControlDef[], models: ModelMap, db: Db, path: ModelPath = []): FormInstance
{
    let next = instance;
    const replace = (param: string, value: unknown): void =>
    {
        next = { ...next, controls: next.controls.map(control => control.param === param ? { ...control, value } : control) };
    };

    for (const control of controls)
    {
        const value = next.controls.findLast(entry => entry.param === control.param)?.value;
        switch (control.type)
        {
            case 'tab':
            case 'collapsible':
            case 'popup':
            case 'layoutColumn':
                next = dropLiveCopies(next, control.controls, models, db, path);
                break;
            case 'looper':
            {
                if (!Array.isArray(value))
                    break;
                const rows = value.map((row: unknown) => isInstance(row) ? dropLiveCopies(row, control.controls, models, db, path) : row);
                if (rows.some((row, index) => row !== value[index]))
                    replace(control.param, rows);
                break;
            }
            case 'model':
            {
                const resolved = resolveModel(control, models, path);
                if (!isInstance(value) || !resolved.controls)
                    break;
                const defaults = liveDefaults(resolved.controls, new InstanceEntity(value), db);
                // Intent: the live row owns everything nested in this model, so its loopers are compared whole
                const model = defaults ? withoutCopies(value, defaults) : dropLiveCopies(value, resolved.controls, models, db, resolved.path);
                if (model !== value)
                    replace(control.param, model);
                break;
            }
        }
    }
    return next;
}

function withoutCopies(instance: FormInstance, defaults: FormInstance): FormInstance
{
    const byParam = new Map(defaults.controls.map(control => [control.param, control]));
    const controls = instance.controls.filter(control => !isCopy(control, byParam.get(control.param)));
    return controls.length === instance.controls.length ? instance : { ...instance, controls };
}

const isCopy = (control: ControlInstance, row: ControlInstance | undefined): boolean =>
    row !== undefined && Object.keys(control).every(key => same(control[key], row[key]));

function same(a: unknown, b: unknown): boolean
{
    if (Object.is(a, b))
        return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b))
        return false;

    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && same(left[key], right[key]));
}

const isInstance = (value: unknown): value is FormInstance =>
    typeof value === 'object' && value !== null && Array.isArray((value as FormInstance).controls);
