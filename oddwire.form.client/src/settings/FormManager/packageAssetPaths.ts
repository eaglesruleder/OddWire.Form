export function normalizePackageAssetPath(path: string): string
{
    const normalized = path.replaceAll('\\', '/');
    if (!normalized || /[:?#]/.test(normalized) || Array.from(normalized).some(char => char.charCodeAt(0) < 32)
        || normalized.split('/').some(part => !part || part === '.' || part === '..'))
        throw new Error(`Invalid package asset path "${path}"`);
    return normalized;
}

export function packageAssetRoot(path: string): 'values' | 'images' | undefined
{
    const normalized = path.replaceAll('\\', '/');
    const root = /^(?:[A-Za-z]:|[./])*(images|values)\//.exec(normalized)?.[1];
    return root === 'images' || root === 'values' ? root : undefined;
}

// JSZip indexes entries by name and drops an earlier duplicate. Check archive names before loading it.
export function checkPackageAssetNames(bytes: ArrayBuffer): void
{
    const view = new DataView(bytes);
    const end = findDirectoryEnd(view);
    if (end === undefined)
        return; // The ZIP loader reports malformed archives.
    const directory = readDirectory(view, end);
    let position = directory.end - directory.size;
    const decoder = new TextDecoder();
    const seen = new Set<string>();
    for (let index = 0; index < directory.count; index++)
    {
        if (position < 0 || position + 46 > directory.end || view.getUint32(position, true) !== 0x02014b50)
            throw new Error('Invalid ZIP central directory');
        const length = view.getUint16(position + 28, true);
        const next = position + 46 + length + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
        if (next > directory.end)
            throw new Error('Invalid ZIP entry name');
        const raw = decoder.decode(new Uint8Array(bytes, position + 46, length));
        if ((packageAssetRoot(raw) || /^(?:[A-Za-z]:|[./])*(db|models)[\\/]/.test(raw)) && !/[\\/]$/.test(raw))
        {
            const path = normalizePackageAssetPath(raw);
            if (seen.has(path))
                throw new Error(`Invalid or duplicate package asset "${path}"`);
            seen.add(path);
        }
        position = next;
    }
}

function readDirectory(view: DataView, end: number): { end: number; count: number; size: number }
{
    const count = view.getUint16(end + 10, true);
    const size = view.getUint32(end + 12, true);
    const locator = end - 20;
    if ((count === 0xffff || size === 0xffffffff) && locator >= 0 && view.getUint32(locator, true) === 0x07064b50)
    {
        const record = Number(view.getBigUint64(locator + 8, true));
        if (record + 56 > locator || view.getUint32(record, true) !== 0x06064b50)
            throw new Error('Invalid ZIP64 central directory');
        return { end: record, count: Number(view.getBigUint64(record + 32, true)), size: Number(view.getBigUint64(record + 40, true)) };
    }
    return { end, count, size };
}

function findDirectoryEnd(view: DataView): number | undefined
{
    const last = view.byteLength - 22;
    for (let offset = last; offset >= Math.max(0, last - 65535); offset--)
        if (view.getUint32(offset, true) === 0x06054b50 && offset + 22 + view.getUint16(offset + 20, true) === view.byteLength)
            return offset;
}

export function packageImageMime(path: string): string | undefined
{
    if (/\.png$/i.test(path))
        return 'image/png';
    if (/\.jpe?g$/i.test(path))
        return 'image/jpeg';
}
