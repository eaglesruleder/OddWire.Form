import type { ModelMap } from '../_components/controllist/models/resolveModel';
import type { PackageRegistry, PackageResources } from './PackageResourceStore';
import { COLLABORATIVE_SCOPE, GLOBAL_SCOPE } from './types';
import type { LookupTable } from './types';
import { canonicalLookupKey, indexLookupRows, resolveLookupOverlay } from './lookupOverlay';

type ResourceLayer = { scope: string; publisher?: string; resources: PackageResources };
type FoldOptions = { strict?: string; warn?: (message: string) => void };

export function resourceLayers(app: PackageResources, registry: PackageRegistry, formId?: string, legacyLocal?: PackageResources): ResourceLayer[]
{
    const layers: ResourceLayer[] = [
        { scope: GLOBAL_SCOPE, resources: app },
        ...Object.entries(registry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
            .map(([publisher, snapshot]) => ({ scope: COLLABORATIVE_SCOPE, publisher, resources: snapshot.published })),
    ];
    if (formId && formId !== GLOBAL_SCOPE && formId !== COLLABORATIVE_SCOPE)
    {
        const local = (Object.hasOwn(registry, formId) ? registry[formId].local : undefined) ?? legacyLocal;
        if (local)
            layers.push({ scope: formId, resources: local });
    }
    return layers;
}

export function resolveResourceModels(layers: ResourceLayer[], warn?: FoldOptions['warn']): ModelMap
{
    const models = new Map<string, PackageResources['models'][number]>();
    const publishers = new Map<string, string>();
    for (const layer of layers)
        for (const model of layer.resources.models)
        {
            if (layer.publisher)
            {
                const previous = publishers.get(model.modelId);
                if (previous && warn && !sameValue(models.get(model.modelId), model))
                    warn(`Model "${model.modelId}" differs between "${previous}" and "${layer.publisher}"; "${layer.publisher}" wins`);
                publishers.set(model.modelId, layer.publisher);
            }
            models.set(model.modelId, model);
        }
    return Object.fromEntries(models);
}

export function resolveResourceTables(layers: ResourceLayer[], options: FoldOptions = {}): Record<string, LookupTable>
{
    const tables = new Map<string, LookupTable>();
    const origins = new Map<string, Map<string, { publisher: string; value: unknown }>>();
    for (const layer of layers)
        for (const table of layer.resources.tables)
        {
            const name = table.tableName;
            const base = tables.get(name);
            if (layer.scope === GLOBAL_SCOPE || (!layer.publisher && (table.mergeMode === undefined || table.mergeMode === 'replace')))
            {
                tables.set(name, table);
                continue;
            }
            try
            {
                if (!layer.publisher && table.mergeMode !== 'overlay')
                    throw new Error('Invalid lookup merge mode');
                const merged = resolveLookupOverlay(base, table);
                if (options.warn)
                {
                    if (layer.publisher)
                        recordFields(table, layer.publisher, origins, options.warn);
                    else if (!base)
                        options.warn(`Lookup overlay "${name}" in "${layer.scope}" has no global base. Only local rows are available.`);
                }
                tables.set(name, merged);
            }
            catch (error)
            {
                const message = `Lookup overlay "${name}" in "${layer.publisher ?? layer.scope}" was skipped: ${error instanceof Error ? error.message : String(error)}`;
                if ((layer.publisher ?? layer.scope) === options.strict)
                    throw new Error(message, { cause: error });
                options.warn?.(message);
                const key = base?.primaryKey ?? table.primaryKey;
                if (base && key)
                    try { indexLookupRows(base, key); }
                    catch { tables.delete(name); }
            }
        }
    return Object.fromEntries(tables);
}

function recordFields(table: LookupTable, publisher: string, origins: Map<string, Map<string, { publisher: string; value: unknown }>>, warn: NonNullable<FoldOptions['warn']>): void
{
    const key = table.primaryKey;
    if (!key)
        return;
    const fields = origins.get(table.tableName) ?? new Map();
    origins.set(table.tableName, fields);
    const conflicts = new Map<string, string[]>();
    function visit(location: string[], value: unknown)
    {
        const id = JSON.stringify(location);
        const previous = fields.get(id);
        if (previous && previous.publisher !== publisher && !sameValue(previous.value, value))
        {
            const locations = conflicts.get(previous.publisher) ?? [];
            locations.push(location.join('.'));
            conflicts.set(previous.publisher, locations);
        }
        fields.set(id, { publisher, value });
    }
    for (const column of table.schema)
        visit(['schema', column.param], column);
    for (const row of table.rows)
        for (const [field, value] of Object.entries(row))
            if (field !== key && value !== undefined)
                visit(['row', canonicalLookupKey(row[key]) ?? '', field], value);
    for (const [previous, locations] of conflicts)
        warn(`Lookup "${table.tableName}" differs between "${previous}" and "${publisher}" at ${locations.slice(0, 5).join(', ')}${locations.length > 5 ? ` and ${locations.length - 5} more` : ''}; "${publisher}" wins`);
}

function sameValue(a: unknown, b: unknown): boolean
{
    if (Object.is(a, b))
        return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
        return false;
    const left = Object.entries(a);
    return left.length === Object.keys(b).length && left.every(([key, value]) => Object.hasOwn(b, key) && sameValue(value, (b as Record<string, unknown>)[key]));
}

const reported = new Set<string>();
export function reportResourceDiagnostic(message: string): void
{
    if (reported.has(message))
        return;
    if (reported.size >= 200)
        reported.clear();
    reported.add(message);
    console.warn(message);
}
