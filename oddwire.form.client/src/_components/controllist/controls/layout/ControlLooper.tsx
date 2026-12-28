import type { FormInstance } from '../../../../_context/types';
import type { InstanceChange, InstanceEntity } from '../../../../_context/InstanceEntity';

import { ControlButton } from '../ControlButton';
import type { ControlDef, LooperRowInstance } from '../controlTypes';
import { ControlList } from '../../ControlList';
import './layoutControls.css';

type ControlLooperProps = {
    param: string;
    label?: string;
    value?: LooperRowInstance[];
    hidden?: boolean;
    controls: ControlDef[];
    addRows?: boolean | string;
    cellClassName?: string;
    readonly?: boolean;
    onChange?: InstanceChange;
    instance: InstanceEntity;
    };

export function ControlLooper(props: ControlLooperProps)
{
    if (props.hidden)
        return null;

    const rows = normaliseRows(props.value);
    const addRows = props.addRows ?? false;

    const addRow = () =>
        props.onChange?.([...rows, { instanceId: crypto.randomUUID(), controls: [] }], props.param);

    return (
        <div>
            <div className="control-grid">
                {rows.map((row, rowIndex) =>
                {
                    const rowEntity = props.instance.child(row, { looper: props.param, row: row.instanceId ?? rowIndex });
                    const onRowChange: InstanceChange = (value, key, subkey = 'value') =>
                    {
                        rowEntity.setValue(key, subkey, value);
                        props.onChange?.(replaceRow(rows, rowIndex, rowEntity.instance), props.param);
                    };

                    return (
                        <div key={row.instanceId ?? rowIndex} className={props.cellClassName}>
                            <ControlList controls={props.controls} instance={rowEntity} onChange={onRowChange} readonly={props.readonly} />
                        </div>
                        );
                })}
            </div>
            {addRows && !props.readonly &&
            <ControlButton label={typeof addRows === 'string' ? addRows : '+ Add Row'} size="sm" variant="outline-primary" className="looper-add-row" onClick={addRow} />
            }
        </div>
        );
}

function replaceRow(rows: LooperRowInstance[], rowIndex: number, row: FormInstance): LooperRowInstance[]
{
    return rows.map((existing, i) => i === rowIndex ? row : existing) as LooperRowInstance[];
}

function normaliseRows(value: LooperRowInstance[] | undefined): LooperRowInstance[]
{
    if (!Array.isArray(value))
        return [];

    return value.map(row => Array.isArray(row?.controls) ? row : { controls: [] });
}
