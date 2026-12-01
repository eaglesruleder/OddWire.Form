import { readFile, writeFile } from 'node:fs/promises';

async function main()
{
    const args = process.argv.slice(2);
    if (args.length !== 3)
        throw new Error('Usage: node tools/map-lookup-table.mjs <source.json> <map.json> <output.json>');

    const [sourcePath, mapPath, outputPath] = args;
    const source = JSON.parse(await readJson(sourcePath));
    const map = JSON.parse(await readJson(mapPath));
    const table = mapLookupTable(source, map);
    await writeFile(outputPath, JSON.stringify(table, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
}

function mapLookupTable(source, map)
{
    if (!isRecord(map) || !isRecord(map.fields) || Object.keys(map.fields).length === 0)
        throw new Error('Expected a mapping with "rows" and a nonempty "fields" object');

    const fields = Object.entries(map.fields).map(([param, pointer]) =>
    {
        if (!param.trim() || ['__proto__', 'constructor', 'prototype'].includes(param))
            throw new Error(`Invalid output field ${JSON.stringify(param)}`);
        return { param, path: parsePointer(pointer, `fields.${param}`) };
    });
    const sourceRows = readAt(source, parsePointer(map.rows, 'rows'), 'source rows');
    if (!Array.isArray(sourceRows))
        throw new Error('The "rows" pointer must select an array');

    const schema = fields.map(({ param }) => ({ type: 'text', param, label: param }));
    const rows = sourceRows.map((row, index) => Object.fromEntries(
        fields.map(({ param, path }) => [param, readAt(row, path, `row ${index + 1}, field ${param}`)])));

    return { schema, rows };
}

function parsePointer(pointer, label)
{
    if (pointer === '')
        return [];
    if (typeof pointer !== 'string' || !pointer.startsWith('/') || /~(?![01])/.test(pointer))
        throw new Error(`${label} must be a JSON Pointer (for example, "/entries/0/rows")`);

    return pointer.slice(1).split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function readAt(value, path, label)
{
    for (const key of path)
    {
        const validIndex = !Array.isArray(value) || /^(0|[1-9]\d*)$/.test(key);
        if (value === null || typeof value !== 'object' || !validIndex || !Object.hasOwn(value, key))
            throw new Error(`Missing source value for ${label} at key ${JSON.stringify(key)}`);
        value = value[key];
    }
    return value;
}

function isRecord(value)
{
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readJson(path)
{
    return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
}

main().catch(error =>
{
    process.stderr.write(`map-lookup-table: ${error.message}\n`);
    process.exitCode = 1;
});
