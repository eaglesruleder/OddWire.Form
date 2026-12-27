import { readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, join, relative, resolve, sep } from 'node:path';
import JSZip from 'jszip';

async function main()
{
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length)
        throw new Error('Usage: node tools/bundle-form.mjs <form-source-directory>');

    const source = resolve(directory);
    const entries = await readdir(source, { recursive: true, withFileTypes: true });
    const packageFolders = new Set(['db', 'models', 'images', 'values', 'instances', 'export']);
    // 5etools.json: the request the 5etools mod resolves at install (see src/settings/FormManager/packageMods.ts)
    const rootFiles = new Set(['form.json', 'manifest.json', 'instances.json', '5etools.json']);
    const canonicalPdf = join(source, 'export', 'pdf', 'template.pdf');
    const hasCanonicalPdf = entries.some(entry => entry.isFile() && join(entry.parentPath, entry.name) === canonicalPdf);
    const zip = new JSZip();
    for (const entry of entries)
    {
        if (!entry.isFile())
            continue;
        const path = join(entry.parentPath, entry.name);
        const parts = relative(source, path).split(sep);
        // Intent: the form loader consumes one PDF template. Keep adjacent authoring images out when a finished PDF exists.
        if (hasCanonicalPdf && parts[0] === 'export' && parts[1] === 'pdf' && path !== canonicalPdf)
            continue;
        if (parts.length === 1 ? rootFiles.has(parts[0]) : packageFolders.has(parts[0]))
            zip.file(parts.join('/'), await readFile(path));
    }

    if (!zip.file('form.json'))
        throw new Error(`Missing form.json in ${source}`);

    const output = `${source}.zip`;
    const staging = `${output}.${randomUUID()}.tmp`;
    try
    {
        await writeFile(staging, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), { flag: 'wx' });
        await rename(staging, output);
    }
    finally
    {
        await unlink(staging).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    process.stdout.write(`Bundled ${basename(output)}\n`);
}

main().catch(error =>
{
    process.stderr.write(`bundle-form: ${error.message}\n`);
    process.exitCode = 1;
});
