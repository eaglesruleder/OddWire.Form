import { useState } from 'react';

import type { ControlDef, LabelHeading } from '../controlTypes';
import type { InstanceEntity, InstanceChange } from '../../../../_context/InstanceEntity';
import type { ResolvedIcon } from '../../resolveIcon';

import { ControlList } from '../../ControlList';
import { labelHeadingClass } from '../labelHeading';
import { stickyTop } from './stickyTop';
import './layoutControls.css';

type ControlCollapsibleProps = {
    param: string;
    label?: string;
    labelHeading?: LabelHeading;
    subtitle?: string;
    icon?: ResolvedIcon;
    hidden?: boolean;
    disabled?: boolean;   // header stays visible but cannot be opened
    controls: ControlDef[];
    instance: InstanceEntity;
    onChange: InstanceChange;
    depth?: number;
    readonly?: boolean;
    };

export function ControlCollapsible(props: ControlCollapsibleProps)
{
    const [expanded, setExpanded] = useState(false);

    if (props.hidden)
        return null;

    const depth = props.depth ?? 0;
    const open = expanded && !props.disabled;

    return (
        <div className="collapsible mb-3">
            <button
                type="button"
                className="collapsible-header flex items-center gap"
                style={{ top: stickyTop(depth) }}
                aria-expanded={open}
                disabled={props.disabled}
                onClick={() => setExpanded(value => !value)}
            >
                <span className="collapsible-chevron">{open ? '▾' : '▸'}</span>
                <span className="collapsible-title fill">
                    <span className={labelHeadingClass(props.labelHeading, 'h5')}>{props.label ?? props.param}</span>
                </span>
                {props.subtitle && <span className="collapsible-subtitle">{props.subtitle}</span>}
                {props.icon && ('src' in props.icon
                ?   <img className="collapsible-icon-img" src={props.icon.src} alt="" />
                :   <span className="collapsible-icon" aria-hidden="true">{props.icon.text}</span>
                )}
            </button>
            {open &&
            <div className="collapsible-body">
                <ControlList controls={props.controls} instance={props.instance} onChange={props.onChange} depth={depth + 1} readonly={props.readonly} />
            </div>
            }
        </div>
        );
}
