import type { LookupTable } from './types';
import { isSafeLookupKey } from './lookupKeys';

type Row = Record<string, unknown>;

export function lookupKeyParam(table: Pick<LookupTable, 'primaryKey' | 'schema'>): string
{
    return table.primaryKey ?? table.schema[0]?.param ?? 'id';
}

export function canonicalLookupKey(value: unknown): string | undefined
{
    if (typeof value === 'string' && value.trim() !== '')
        return value;
    if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
}

export function indexLookupRows(table: LookupTable, key: string): Map<string, Row>
{
    const indexed = new Map<string, Row>();
    for (const [index, row] of table.rows.entries())
    {
        const id = row && typeof row === 'object' && Object.hasOwn(row, key) ? canonicalLookupKey(row[key]) : undefined;
        if (id === undefined)
            throw new Error(`Invalid "${key}" in row ${index + 1}`);
        if (indexed.has(id))
            throw new Error(`Duplicate "${key}" value "${id}"`);
        indexed.set(id, row);
    }
    return indexed;
}

export function validateLookupIdentity(table: LookupTable): void
{
    if (table.mergeMode !== undefined && table.mergeMode !== 'replace' && table.mergeMode !== 'overlay')
        throw new Error('Invalid lookup merge mode');
    if (table.primaryKey !== undefined)
    {
        if (!isSafeLookupKey(table.primaryKey))
            throw new Error('Invalid lookup primary key');
        indexLookupRows(table, table.primaryKey);
    }
}

export function resolveLookupOverlay(base: LookupTable | undefined, local: LookupTable): LookupTable
{
    const primaryKey = local.primaryKey ?? base?.primaryKey;
    if (!isSafeLookupKey(primaryKey))
        throw new Error('Declare a primaryKey on the overlay or its global base');
    if (base?.primaryKey !== undefined && base.primaryKey !== primaryKey)
        throw new Error(`Primary key "${primaryKey}" conflicts with global key "${base.primaryKey}"`);

    const localRows = indexLookupRows(local, primaryKey);
    const baseRows = base ? indexLookupRows(base, primaryKey) : new Map<string, Row>();
    const rows: Row[] = [];

    for (const [id, row] of baseRows)
    {
        const override = localRows.get(id);
        rows.push(override ? { ...row, ...definedColumns(override), [primaryKey]: row[primaryKey] } : row);
        localRows.delete(id);
    }
    for (const row of localRows.values())
        rows.push(definedColumns(row));

    const columns = new Map((base?.schema ?? []).map(column => [column.param, column]));
    for (const column of local.schema)
        columns.set(column.param, column);
    if (columns.size === 0)
        columns.set(primaryKey, { type: 'text', param: primaryKey, label: primaryKey });

    return { tableName: local.tableName, primaryKey, schema: [...columns.values()], rows, lastUpdated: local.lastUpdated ?? base?.lastUpdated };
}

export function definedColumns(row: Row): Row
{
    return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}
