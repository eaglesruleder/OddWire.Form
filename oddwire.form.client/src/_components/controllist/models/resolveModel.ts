import type { ControlDef, ModelControlDef } from '../controls/controlTypes';
import type { FormInstance } from '../../../_context/types';
import { isSafeLookupKey } from '../../../_context/lookupKeys';

export type ModelDefinition = { modelId: string; label?: string; controls: ControlDef[] };
export type PackagedModelDefinition = ModelDefinition & { global?: boolean };
export type ModelMap = Readonly<Record<string, ModelDefinition>>;
export type ModelPath = ReadonlyArray<string | undefined>;

const MAX_MODEL_DEPTH = 32;
const layouts = new Set(['tab', 'collapsible', 'popup', 'layoutColumn', 'looper']);
const leaves = new Set(['label', 'text', 'textarea', 'checkbox', 'calc', 'image', 'signature', 'radio', 'dropdown']);

export function validateModel(value: unknown): asserts value is PackagedModelDefinition
{
    if (!record(value) || !isModelId(value.modelId)
        || (value.label !== undefined && typeof value.label !== 'string')
        || (value.global !== undefined && typeof value.global !== 'boolean')
        || !Array.isArray(value.controls))
        throw new Error('Expected a model ID and a controls array');

    validateModelControls(value.controls);
}

export function validateFormModels(controls: unknown[]): void
{
    if (!Array.isArray(controls))
        throw new Error('Expected a form controls array');
    validateModelControls(controls, 0, false);
}

function validateModelControls(controls: unknown[], depth = 0, strict = true): void
{
    if (depth > MAX_MODEL_DEPTH)
        throw new Error('Control definitions are nested too deeply');
    for (const control of controls)
    {
        if (!record(control) || typeof control.type !== 'string')
        {
            if (strict)
                throw new Error('Each control must have a type and a valid param');
            continue;
        }
        if ((strict || control.type === 'model') && !isSafeLookupKey(control.param))
            throw new Error('Each model control must have a valid param');
        if (control.type === 'model')
        {
            if ((control.src !== undefined && !isModelId(control.src))
                || (control.controls !== undefined && !Array.isArray(control.controls))
                || (control.src === undefined && !Array.isArray(control.controls)))
                throw new Error(`Model "${control.param}" requires a valid source or inline controls`);
            if (Array.isArray(control.controls))
                validateModelControls(control.controls, depth + 1);
        }
        else if (layouts.has(control.type))
        {
            if (strict && !Array.isArray(control.controls))
                throw new Error(`Layout "${control.param}" requires a controls array`);
            if (Array.isArray(control.controls))
                validateModelControls(control.controls, depth + 1, strict);
        }
        else if (strict && !leaves.has(control.type))
            throw new Error(`Unknown control type "${control.type}"`);
    }
}

function isModelId(value: unknown): value is string
{
    return isSafeLookupKey(value) && value === value.trim() && !/[\\/:]/.test(value);
}

export function resolveModel(control: ModelControlDef, models: ModelMap, path: ModelPath)
    : { controls?: ControlDef[]; path: ModelPath; diagnostic?: string }
{
    if (path.length >= MAX_MODEL_DEPTH)
        return { path, diagnostic: `Model "${control.param}" exceeds the maximum nesting depth` };

    const { src, controls } = control;
    if (!src && Array.isArray(controls))
        return { controls, path: [...path, undefined] };

    if (src && !path.includes(src) && Object.hasOwn(models, src))
        return { controls: models[src].controls, path: [...path, src] };

    const diagnostic = !src ? `Model "${control.param}" has no definition`
        : path.includes(src) ? `Recursive model reference "${src}"`
        : `Model "${src}" is unavailable`;
    return Array.isArray(controls)
        ? { controls, path: [...path, undefined], diagnostic }
        : { path, diagnostic };
}

export function nestedInstance(value: unknown): FormInstance
{
    return record(value) && Array.isArray(value.controls) ? value as FormInstance : { controls: [] };
}

function record(value: unknown): value is Record<string, unknown>
{
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
