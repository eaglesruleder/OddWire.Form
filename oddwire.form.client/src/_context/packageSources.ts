import { resolvePackageMods } from '../settings/FormManager/packageMods';
import type { PackageModResult } from '../settings/FormManager/packageMods';
import type { BundledFormPackage } from '../settings/FormManager/formPackages';
import type { PackageResourceStore } from './PackageResourceStore';
import type { LookupTable } from './types';

type Row = Record<string, unknown>;

// Intent: a package's fetched rows become ordinary published tables before anything else looks at it. A row that cannot be fetched
// keeps the data already installed here, under the package's own overrides.
export async function addFetchedTables(pkg: BundledFormPackage, installed: LookupTable[], online: boolean): Promise<{ pkg: BundledFormPackage; incomplete: boolean }>
{
    if (!pkg.mods || Object.keys(pkg.mods).length === 0)
        return { pkg, incomplete: false };

    const { tables, missing } = await resolvePackageMods(pkg.mods, online);
    const own = pkg.published?.tables ?? [];
    const clash = tables.find(table => own.some(entry => entry.tableName === table.tableName));
    if (clash)
        throw new Error(`"${clash.tableName}" is both requested from a mod and packaged as db/${clash.tableName}.global.json`);

    const rows = mapRows(tables, missing, installed, (row, before, isMissing) => isMissing ? { ...before, ...row } : row);
    return { pkg: { ...pkg, published: { models: pkg.published?.models ?? [], tables: [...own, ...rows] } }, incomplete: missing.length > 0 };
}

// Intent: finish forms installed without their fetched data, in the background and again on every launch until it arrives
export async function completePackageSources(store: PackageResourceStore): Promise<void>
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
                const { tables, missing } = await resolvePackageMods(pending ?? {}, true);
                await store.run(async () =>
                {
                    const registry = store.read();
                    const snapshot = registry[formId];
                    if (snapshot?.pending !== pending)
                        return;   // deleted or reinstalled meanwhile

                    const stamp = new Date().toISOString();
                    const next = mapRows(tables, missing, snapshot.published.tables, (row, before, isMissing) => isMissing ? { ...before, ...row, ...assetsOf(row, before) } : { ...row, ...assetsOf(row, before) })
                        .map(table => ({ ...table, lastUpdated: stamp }));
                    const others = snapshot.published.tables.filter(table => !next.some(entry => entry.tableName === table.tableName));
                    const { pending: request, ...rest } = snapshot;
                    await store.write({ ...registry, [formId]:
                        {...rest
                        ,published: { ...snapshot.published, tables: [...others, ...next] }
                        ,...(missing.length > 0 ? { pending: request } : {})
                        } });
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
        const key = table.primaryKey as string;
        const before = new Map(installed.find(entry => entry.tableName === table.tableName)?.rows.map(row => [row[key], row]));
        const absent = new Set(missing.filter(entry => entry.table === table.tableName).map(entry => entry.key));
        return { ...table, rows: table.rows.map(row => merge(row, before.get(row[key]) ?? {}, absent.has(String(row[key])))) };
    });
}

// Intent: package images were captured at install; the request still names their files, so keep the captured values
const assetsOf = (row: Row, before: Row): Row =>
    Object.fromEntries(Object.entries(row)
        .filter(([param, value]) => typeof value === 'object' && value !== null && Object.keys(value).length === 1 && Object.hasOwn(value, 'src') && Object.hasOwn(before, param))
        .map(([param]) => [param, before[param]]));
