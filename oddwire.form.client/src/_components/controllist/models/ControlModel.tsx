import { useContext } from 'react';
import { ControlList } from '../ControlList';
import { ControlError } from '../controls/ControlError';
import type { ModelControlDef } from '../controls/controlTypes';
import { DbContext } from '../lookup/DbContext';
import { clearLiveEdits, liveDefaults } from '../lookup/liveLookup';
import type { InstanceChange, InstanceEntity } from '../../../_context/InstanceEntity';
import { ModelRenderContext } from './ModelRenderContext';
import { nestedInstance, resolveModel } from './resolveModel';

export function ControlModel({ control, instance, onChange, depth }: { control: ModelControlDef; instance: InstanceEntity; onChange: InstanceChange; depth: number })
{
    const context = useContext(ModelRenderContext);
    const db = useContext(DbContext);
    if (control.hidden)
        return null;

    const resolved = resolveModel(control, context.models, context.path);
    const { controls } = resolved;
    if (!controls)
        return <ControlError param={control.param}>{resolved.diagnostic}</ControlError>;

    const child = instance.child(nestedInstance(control.value), { model: control.param });
    child.defaults = liveDefaults(controls, child, db);
    const onChildChange: InstanceChange = (value, param, subkey = 'value') =>
    {
        if (subkey === 'value')
            clearLiveEdits(controls, child, db, param, value);
        child.setValue(param, subkey, value);
        onChange(child.instance, control.param, 'value');
    };

    return (
        <div className={control.cellClassName}>
            {context.authoring && resolved.diagnostic && <div role="status">{resolved.diagnostic}. Using inline controls.</div>}
            <ModelRenderContext.Provider value={{ ...context, path: resolved.path }}>
                <ControlList controls={controls} instance={child} onChange={onChildChange} readonly={control.readonly} depth={depth} />
            </ModelRenderContext.Provider>
        </div>
        );
}
