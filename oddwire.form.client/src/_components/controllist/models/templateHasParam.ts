import type { ControlDef } from '../controls/controlTypes';
import type { ModelMap } from './resolveModel';

// Intent: whether a param is declared anywhere in a form, looking through layouts and the models it references
export function templateHasParam(controls: ControlDef[], models: ModelMap, param: string, seen: ReadonlySet<string> = new Set()): boolean
{
    return controls.some(control =>
    {
        if (control.param === param)
            return true;
        if (control.type === 'model' && control.src && Object.hasOwn(models, control.src))
            return !seen.has(control.src) && templateHasParam(models[control.src].controls, models, param, new Set([...seen, control.src]));

        const children = (control as { controls?: unknown }).controls;
        return Array.isArray(children) && templateHasParam(children as ControlDef[], models, param, seen);
    });
}
