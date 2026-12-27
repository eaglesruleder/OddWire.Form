import type { LookupTable } from '../../_context/types';
import { resolve5etools } from '../../mods/5etools/packageSource';

export type PackageModResult =
    {tables: LookupTable[]    // published to every form
    ,local: LookupTable[]     // for the requesting form only
    // What could not be fetched: a row holding only its key and overrides, or without a key a whole table left empty
    ,missing: { table: string; key?: string }[]
    };

// Intent: online = false returns every row without touching the network
type PackageMod = (request: unknown, online: boolean) => Promise<PackageModResult>;

// Intent: <name>.json at a package root is handed to the mod registered here. Packages carry requests, never code.
const packageMods: Record<string, PackageMod> = { '5etools': resolve5etools };

export type PackageModRequests = Record<string, unknown>;
export const packageModNames = Object.keys(packageMods);

export async function resolvePackageMods(requests: PackageModRequests, online: boolean): Promise<PackageModResult>
{
    const results = await Promise.all(Object.entries(requests).map(async ([name, request]) =>
    {
        try
        {
            return await packageMods[name](request, online);
        }
        catch (error)
        {
            throw new Error(`Invalid ${name}.json: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
    }));
    return { tables: results.flatMap(result => result.tables), local: results.flatMap(result => result.local), missing: results.flatMap(result => result.missing) };
}
