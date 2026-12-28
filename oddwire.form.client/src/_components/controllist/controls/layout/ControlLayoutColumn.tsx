import type { ControlDef } from '../controlTypes';
import type { InstanceEntity, InstanceChange } from '../../../../_context/InstanceEntity';

import { ControlList } from '../../ControlList';

type ControlLayoutColumnProps = {
    hidden?: boolean;
    className?: string;
    cellClassName?: string;
    controls?: ControlDef[];
    instance: InstanceEntity;
    onChange: InstanceChange;
    depth?: number;
    readonly?: boolean;
    };

// Intent: bare container — stacks its controls inside one grid cell. No chrome and no value scope of its own.
export function ControlLayoutColumn(props: ControlLayoutColumnProps)
{
    if (props.hidden)
        return null;

    return (
        <div className={[props.className, props.cellClassName].filter(Boolean).join(' ')}>
            <ControlList controls={props.controls ?? []} instance={props.instance} onChange={props.onChange} depth={props.depth} readonly={props.readonly} />
        </div>
        );
}
