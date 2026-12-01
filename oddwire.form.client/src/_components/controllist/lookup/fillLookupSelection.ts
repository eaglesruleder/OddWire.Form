import type { InstanceEntity } from '../../../_context/InstanceEntity';
import type { LookupTable } from '../../../_context/types';
import type { DbOptions } from '../controls/controlTypes';

export function fillLookupSelection(dbOptions: DbOptions | undefined, db: Record<string, LookupTable>, instance: InstanceEntity, value: unknown): void
{
    if (!dbOptions || typeof dbOptions === 'string' || !dbOptions.fill)
        return;

    const table = Object.hasOwn(db, dbOptions.table) ? db[dbOptions.table] : undefined;
    const row = table?.rows.find(entry => String(entry[dbOptions.valueParam] ?? '') === value);
    if (!row)
        return;

    const valuePatch: Record<string, unknown> = Object.create(null);
    const controlPatch: Record<string, Record<string, unknown>> = Object.create(null);
    for (const [column, columnValue] of Object.entries(structuredClone(row)))
    {
        if (column === dbOptions.valueParam)
            continue;

        if (isControlPatch(columnValue))
            controlPatch[column] = columnValue;
        else
            valuePatch[column] = columnValue;
    }

    if (Object.keys(valuePatch).length > 0)
        instance.setValues(valuePatch);

    if (Object.keys(controlPatch).length > 0)
        instance.setControls(controlPatch);
}

function isControlPatch(value: unknown): value is Record<string, unknown>
{
    return typeof value === 'object'
        && value !== null
        && !Array.isArray(value)
        && Object.keys(value).some(key => ['value', 'hidden', 'disabled', 'placeholder', 'readonly', 'rows'].includes(key));
}
