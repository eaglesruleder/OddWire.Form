import type { ControlDef, ControlPdfBox, FlattenCtx } from '../_components/controllist';
import { flattenControl } from '../_components/controllist';
import { evaluateTemplate, hasTemplate, templateRefs } from '../_components/controllist/template';
import type { FormDefinition, LookupTable } from '../_context';

import { InstanceEntity } from '../_context';
import { nestedInstance, resolveModel } from '../_components/controllist/models/resolveModel';
import { liveDefaults } from '../_components/controllist/lookup/liveLookup';
import type { ModelMap, ModelPath } from '../_components/controllist/models/resolveModel';

export type FlattenedInstanceExport = {
    formId: string;
    instanceId?: string;
    label?: string;
    dateExported: string;
    values: Record<string, unknown>;
    pdf: FlattenedPdfField[];
    };

export type FlattenedPdfField = {
    param: string;
    value: unknown;
    pages: Record<string, ControlPdfBox[]>;
    image?: boolean;   // draw the value as an embedded image rather than text
    };

// Intent: a control whose value carries {param} tokens; deferred to a second pass so its referenced params are already flattened
type StagedField = { resolved: ControlDef; template: string };

type ExportScope = { models: ModelMap; path: ModelPath; forPdf: boolean; db: Record<string, LookupTable> };

export function flattenInstance(form: FormDefinition, instance: InstanceEntity, models: ModelMap = {}, forPdf = false, db: Record<string, LookupTable> = {}): FlattenedInstanceExport
{
    const values: Record<string, unknown> = {};
    const pdf: FlattenedPdfField[] = [];

    resolveScope(form.controls, instance, values, pdf, { models, path: [], forPdf, db });

    return {
        formId: form.formId,
        instanceId: instance.instance.instanceId,
        label: form.label,
        dateExported: new Date().toISOString(),
        values,
        pdf,
        };
}
// Intent: flatten a scope in two phases — plain values first, then {param}-templated values once their referents exist
function resolveScope(controls: ControlDef[], instance: InstanceEntity, values: Record<string, unknown>, pdf: FlattenedPdfField[], scope: ExportScope): void
{
    const staged: StagedField[] = [];

    walkControls(controls, instance, values, pdf, staged, scope);
    resolveStaged(staged, values, pdf);
}

// Intent: re-queue a templated field until its staged referents are resolved (handles {a}->{b}->value chains);
// a full pass with no progress means a cycle or a dead ref, so resolve the remainder best-effort (missing -> '')
function resolveStaged(staged: StagedField[], values: Record<string, unknown>, pdf: FlattenedPdfField[]): void
{
    const stagedParams = new Set(staged.map(field => field.resolved.param));

    const emit = (field: StagedField): void =>
    {
        const value = interpolate(field.template, values);
        values[field.resolved.param] = value;
        addPdfField(field.resolved, value, pdf);
    };

    let queue = staged;

    while (queue.length > 0)
    {
        const deferred: StagedField[] = [];

        for (const field of queue)
            if (refsOf(field.template).some(ref => stagedParams.has(ref) && !(ref in values)))
                deferred.push(field);
            else
                emit(field);

        if (deferred.length === queue.length)   // no progress this pass -> cycle/dead ref
        {
            deferred.forEach(emit);
            return;
        }

        queue = deferred;
    }
}

function walkControls(controls: ControlDef[], instance: InstanceEntity, values: Record<string, unknown>, pdf: FlattenedPdfField[], staged: StagedField[], scope: ExportScope): void
{
    for (const control of controls)
        walkControl(control, instance, values, pdf, staged, scope);
}

// Intent: the walker owns the tree walk + pdf emission; flattenControl (the plugin switch) only shapes each node's value
function walkControl(control: ControlDef, instance: InstanceEntity, values: Record<string, unknown>, pdf: FlattenedPdfField[], staged: StagedField[], scope: ExportScope): void
{
    const resolved = instance.resolve(control);
    const effective: ControlDef = control.type === 'calc' && resolved.type === 'calc'
        ? { ...resolved, value: control.value }
        : resolved;

    if (effective.pdf && scope.forPdf && (scope.path.length || effective.type === 'model'))
        throw new Error(`PDF export does not support model-scoped field "${effective.param}"`);

    const ctx: FlattenCtx =
        { recurse: children => walkControls(children, instance, values, pdf, staged, scope)
        , scope: (children, row) => rowScope(children, row, scope)
        , model: model =>
            {
                const result = resolveModel(model, scope.models, scope.path);
                if (!result.controls)
                    throw new Error(result.diagnostic);
                return rowScope(result.controls, model.value, { ...scope, path: result.path }, true);
            }
        };

    const result = flattenControl(effective, ctx);

    if (!result)
        return;

    if (typeof result.value === 'string' && hasTemplate(result.value))
        staged.push({ resolved: effective, template: result.value });
    else
    {
        values[effective.param] = result.value;
        addPdfField(effective, result.value, pdf);
    }
}

// Intent: looper rows flatten in their own scope (with their own two-pass template resolve); pdf boxes inside rows are dropped
function rowScope(controls: ControlDef[], row: unknown, scope: ExportScope, model = false): Record<string, unknown>
{
    const rowInstance = new InstanceEntity(nestedInstance(row));
    if (model)
        rowInstance.defaults = liveDefaults(controls, rowInstance, scope.db);
    const rowValues: Record<string, unknown> = {};

    resolveScope(controls, rowInstance, rowValues, [], scope);

    return rowValues;
}

const refsOf = (template: string): string[] =>
    templateRefs(template);

// Intent: {param} and {param?then:else} substitution against flattened values; unknown/empty params collapse to ''
const interpolate = (template: string, values: Record<string, unknown>): string =>
    evaluateTemplate(template, param => values[param]);

function addPdfField(control: ControlDef, value: unknown, pdf: FlattenedPdfField[]): void
{
    if (!control.pdf)
        return;

    pdf.push({
        param: control.param,
        value,
        pages: control.pdf,
        image: control.type === 'image' || control.type === 'signature',
        });
}
