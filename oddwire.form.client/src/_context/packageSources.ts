import { resolvePackageMods } from '../settings/FormManager/packageMods';
import type { PackageModResult } from '../settings/FormManager/packageMods';
import type { BundledFormPackage } from '../settings/FormManager/formPackages';
import type { PackageResourceStore, PackageSnapshot } from './PackageResourceStore';
import type { LookupTable } from './types';

type Row = Record<string, unknown>;

// Intent: a package's fetched rows become ordinary tables before anything else looks at it. A row that cannot be fetched
// keeps the data already installed here, under the package's own overrides.
export async function addFetchedTables(pkg: BundledFormPackage, installed: PackageSnapshot | undefined, online: boolean): Promise<{ pkg: BundledFormPackage; incomplete: boolean }>
{
    if (!pkg.mods || Object.keys(pkg.mods).length === 0)
        return { pkg, incomplete: false };

    const { tables, local, missing } = await resolvePackageMods(pkg.mods, online);
    const own = pkg.published?.tables ?? [];
    const clash = [...tables, ...local].find(table => [...own, ...pkg.tables].some(entry => entry.tableName === table.tableName));
    if (clash)
        throw new Error(`"${clash.tableName}" is both requested from a mod and packaged in db/`);

    const merge = (row: Row, before: Row, isMissing: boolean): Row => isMissing ? { ...before, ...row } : row;
    return {
        pkg:
            {...pkg
            ,tables: [...pkg.tables, ...mapRows(local, missing, installed?.local?.tables ?? [], merge)]
            ,published: { models: pkg.published?.models ?? [], tables: [...own, ...mapRows(tables, missing, installed?.published.tables ?? [], merge)] }
            },
        incomplete: missing.length > 0,
    };
}

// Intent: finish forms installed without their fetched data, in the background and again on every launch until it arrives.
// onTablesArrived: a table that was empty now has rows, so sheets saved meanwhile hold selections that were never filled
export async function completePackageSources(store: PackageResourceStore, onTablesArrived?: (formId: string) => Promise<void>): Promise<void>
{
    const waiting = Object.entries(store.read()).filter(([, snapshot]) => snapshot.pending);
    if (waiting.length === 0)
        return;

    store.setCompleting(true);
    try
    {
        await Promise.all(waiting.map(async ([formId, { pending }]) =>
        {
            try
            {
                const { tables, local, missing } = await resolvePackageMods(pending ?? {}, true);
                await store.run(async () =>
                {
                    const registry = store.read();
                    const snapshot = registry[formId];
                    if (snapshot?.pending !== pending)
                        return;   // deleted or reinstalled meanwhile

                    const stamp = new Date().toISOString();
                    const update = (fetched: LookupTable[], installed: LookupTable[]): LookupTable[] =>
                    {
                        const next = mapRows(fetched, missing, installed, (row, before, isMissing) => ({ ...(isMissing ? before : {}), ...row, ...assetsOf(row, before) }))
                            .map(table => ({ ...table, lastUpdated: stamp }));
                        return [...installed.filter(table => !next.some(entry => entry.tableName === table.tableName)), ...next];
                    };
                    const before = snapshot.local?.tables ?? [];
                    const after = update(local, before);
                    const { pending: request, ...rest } = snapshot;
                    await store.write({ ...registry, [formId]:
                        {...rest
                        ,local: { models: snapshot.local?.models ?? [], tables: after }
                        ,published: { ...snapshot.published, tables: update(tables, snapshot.published.tables) }
                        ,...(missing.length > 0 ? { pending: request } : {})
                        } });
                    if (before.some(table => table.rows.length === 0 && after.some(entry => entry.tableName === table.tableName && entry.rows.length > 0)))
                        await onTablesArrived?.(formId);
                });
            }
            catch (error)
            {
                console.warn(`Could not complete the data for "${formId}"`, error);
            }
        }));
    }
    finally
    {
        store.setCompleting(false);
    }
}

function mapRows(tables: LookupTable[], missing: PackageModResult['missing'], installed: LookupTable[], merge: (row: Row, before: Row, missing: boolean) => Row): LookupTable[]
{
    return tables.map(table =>
    {
        const held = installed.find(entry => entry.tableName === table.tableName)?.rows ?? [];
        const gaps = missing.filter(entry => entry.table === table.tableName);
        if (gaps.some(gap => gap.key === undefined))
            return { ...table, rows: held };

        const key = table.primaryKey;
        if (key === undefined)
            return table;
        const before = new Map(held.map(row => [row[key], row]));
        const absent = new Set(gaps.map(gap => gap.key));
        return { ...table, rows: table.rows.map(row => merge(row, before.get(row[key]) ?? {}, absent.has(String(row[key])))) };
    });
}

// Intent: package images were captured at install; the request still names their files, so keep the captured values
const assetsOf = (row: Row, before: Row): Row =>
    Object.fromEntries(Object.entries(row)
        .filter(([param, value]) => typeof value === 'object' && value !== null && Object.keys(value).length === 1 && Object.hasOwn(value, 'src') && Object.hasOwn(before, param))
        .map(([param]) => [param, before[param]]));
