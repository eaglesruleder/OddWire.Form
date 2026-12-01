import type { ControlInstance, FormInstance } from './types';
import { isSafeLookupKey } from './lookupKeys';
import { mergeInstances } from './InstanceEntity';

export type ModelRowMigration = { version: string; rules: ModelRowRule[] };
type ModelRowRule = { looper: string; model: string; params: string[] };

export function validateModelRowMigration(value: unknown, version?: string): asserts value is ModelRowMigration
{
    if (!record(value) || !version || value.version !== version || !Array.isArray(value.rules))
        throw new Error('Model row migration must match the package version and declare rules');
    for (const rule of value.rules)
        if (!record(rule) || !isSafeLookupKey(rule.looper) || !isSafeLookupKey(rule.model)
            || !Array.isArray(rule.params) || !rule.params.every(isSafeLookupKey) || rule.params.includes(rule.model))
            throw new Error('A model row migration rule needs a looper, model and valid child params');
}

export function migrateModelRows(instance: FormInstance, migration: ModelRowMigration): FormInstance
{
    const rules = new Map(migration.rules.map(rule => [rule.looper, rule]));
    let changed = false;
    const controls = instance.controls.map(control =>
    {
        const rule = rules.get(control.param);
        if (!rule || !Array.isArray(control.value))
            return control;
        const params = new Set(rule.params);
        let groupChanged = false;
        const value = control.value.map((row: unknown) =>
        {
            if (!isInstance(row))
                return row;
            const moved = row.controls.filter(child => params.has(child.param));
            if (moved.length === 0)
                return row;
            const model = row.controls.findLast(child => child.param === rule.model);
            if (model?.value !== undefined && !isInstance(model.value))
                return row; // Intent: preserve an explicitly authored null or other newer value.

            const current = model?.value ?? { controls: [] };
            const nested = mergeInstances({ ...current, controls: moved }, current);
            const next: ControlInstance = { ...model, param: rule.model, value: nested };
            groupChanged = true;
            return { ...row, controls: [...row.controls.filter(child => !params.has(child.param) && child.param !== rule.model), next] };
        });
        changed ||= groupChanged;
        return groupChanged ? { ...control, value } : control;
    });
    return changed ? { ...instance, controls } : instance;
}

function isInstance(value: unknown): value is FormInstance
{
    return record(value) && Array.isArray(value.controls);
}

function record(value: unknown): value is Record<string, unknown>
{
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
