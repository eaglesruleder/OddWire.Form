const REPOSITORY = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src';
const STALLED_AFTER = 30_000;

// Intent: catalogues browse the newest data; a package pins a release tag so its rows cannot change underneath it
export const LATEST = 'master';

export async function fetchUpstream<T>(path: string, version: string = LATEST): Promise<T>
{
    const response = await fetch(`${REPOSITORY}/${version}/data/${path}`, { signal: AbortSignal.timeout(STALLED_AFTER) });

    if (!response.ok)
        throw new Error(`Could not download ${path} (${response.status})`, { cause: response.status });

    return await response.json() as T;
}
