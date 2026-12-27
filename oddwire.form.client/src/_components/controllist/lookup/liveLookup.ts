import { InstanceEntity } from '../../../_context/InstanceEntity';
import type { FormInstance, LookupTable } from '../../../_context/types';
import type { ControlDef, DbOptions } from '../controls/controlTypes';
import { fillLookupSelection } from './fillLookupSelection';

type LiveSource = { param: string; dbOptions: Exclude<DbOptions, string> };
type Db = Record<string, LookupTable>;

// Intent: the selected row as read-only defaults beneath a model's own values, so only the key and real edits are stored.
// undefined → the scope has no live dropdown.
export function liveDefaults(controls: ControlDef[], instance: InstanceEntity, db: Db): FormInstance | undefined
{
    const sources = liveSources(controls);
    if (sources.length === 0)
        return undefined;

    const defaults = new InstanceEntity({ controls: [] });
    for (const { param, dbOptions } of sources)
        fillLookupSelection(dbOptions, db, defaults, instance.get(param)?.value);
    return defaults.instance;
}

// Intent: picking another row drops the edits made over the previous one; params outside the table are left alone
export function clearLiveEdits(controls: ControlDef[], instance: InstanceEntity, db: Db, param: string, next: unknown): void
{
    const source = liveSources(controls).find(entry => entry.param === param);
    if (!source || !Object.hasOwn(db, source.dbOptions.table))
        return;

    const { table, valueParam } = source.dbOptions;
    const selected = [instance.get(param)?.value, next];
    for (const row of db[table].rows)
        if (selected.includes(String(row[valueParam] ?? '')))
            for (const column of Object.keys(row))
                if (column !== param)
                    instance.setValue(column, 'value', undefined);
}

function liveSources(controls: ControlDef[]): LiveSource[]
{
    return controls.flatMap(control =>
    {
        switch (control.type)
        {
            case 'dropdown':
            case 'radio':
                return typeof control.dbOptions === 'object' && control.dbOptions.fill === 'live'
                    ? [{ param: control.param, dbOptions: control.dbOptions }] : [];
            case 'tab':
            case 'collapsible':
            case 'popup':
            case 'layoutColumn':
                return liveSources(control.controls);
            default:
                return [];
        }
    });
}
