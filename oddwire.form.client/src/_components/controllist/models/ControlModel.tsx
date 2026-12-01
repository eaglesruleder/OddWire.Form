import { useContext } from 'react';
import { ControlList } from '../ControlList';
import { ControlError } from '../controls/ControlError';
import type { ModelControlDef } from '../controls/controlTypes';
import type { InstanceChange, InstanceEntity } from '../../../_context/InstanceEntity';
import { ModelRenderContext } from './ModelRenderContext';
import { nestedInstance, resolveModel } from './resolveModel';

export function ControlModel({ control, instance, onChange, depth }: { control: ModelControlDef; instance: InstanceEntity; onChange: InstanceChange; depth: number })
{
    const context = useContext(ModelRenderContext);
    if (control.hidden)
        return null;

    const resolved = resolveModel(control, context.models, context.path);
    if (!resolved.controls)
        return <ControlError param={control.param}>{resolved.diagnostic}</ControlError>;

    const child = instance.child(nestedInstance(control.value), { model: control.param });
    const onChildChange: InstanceChange = (value, param, subkey = 'value') =>
    {
        child.setValue(param, subkey, value);
        onChange(child.instance, control.param, 'value');
    };

    return (
        <div className={control.cellClassName}>
            {context.authoring && resolved.diagnostic && <div role="status">{resolved.diagnostic}. Using inline controls.</div>}
            <ModelRenderContext.Provider value={{ ...context, path: resolved.path }}>
                <ControlList controls={resolved.controls} instance={child} onChange={onChildChange} readonly={control.readonly} depth={depth} />
            </ModelRenderContext.Provider>
        </div>
        );
}
