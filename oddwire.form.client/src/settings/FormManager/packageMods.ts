import type { LookupTable } from '../../_context/types';
import { resolve5etools } from '../../mods/5etools/packageSource';

export type PackageModResult =
    {tables: LookupTable[]
    ,missing: { table: string; key: string }[]   // rows that hold only their key and overrides, because their data could not be fetched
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
    return { tables: results.flatMap(result => result.tables), missing: results.flatMap(result => result.missing) };
}
