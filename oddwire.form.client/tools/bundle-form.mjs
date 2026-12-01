import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import JSZip from 'jszip';

async function main()
{
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length)
        throw new Error('Usage: node tools/bundle-form.mjs <form-source-directory>');

    const source = resolve(directory);
    const entries = await readdir(source, { recursive: true, withFileTypes: true });
    const packageFolders = new Set(['db', 'images', 'instances', 'export']);
    const rootFiles = new Set(['form.json', 'manifest.json', 'instances.json']);
    const zip = new JSZip();
    for (const entry of entries)
    {
        if (!entry.isFile())
            continue;
        const path = join(entry.parentPath, entry.name);
        const parts = relative(source, path).split(sep);
        if (parts.length === 1 ? rootFiles.has(parts[0]) : packageFolders.has(parts[0]))
            zip.file(parts.join('/'), await readFile(path));
    }

    if (!zip.file('form.json'))
        throw new Error(`Missing form.json in ${source}`);

    const output = `${source}.zip`;
    await writeFile(output, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    process.stdout.write(`Bundled ${basename(output)}\n`);
}

main().catch(error =>
{
    process.stderr.write(`bundle-form: ${error.message}\n`);
    process.exitCode = 1;
});
