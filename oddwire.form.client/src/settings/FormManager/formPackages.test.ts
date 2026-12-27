import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { loadFormPackage } from './formPackages';

async function load(files: Record<string, string>)
{
    const zip = new JSZip();
    zip.file('form.json', JSON.stringify({ formId: 'f', controls: [] }));
    for (const [name, content] of Object.entries(files)) zip.file(name, content);
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ arrayBuffer: async () => bytes }));
    return loadFormPackage('test.zip');
}
const valid = JSON.stringify({ tableName: 'ignored', schema: [{ type: 'text', param: 'id' }], rows: [{ id: 'a' }] });
afterEach(() => vi.unstubAllGlobals());

describe('package lookup entries', () =>
{
    it('loads direct JSON tables using filename stems and ignores nested entries', async () =>
    {
        const pkg = await load({ 'db/First.json': valid, 'db/Second.JSON': valid, 'db/nested/Skip.json': valid });
        expect(pkg.tables.map(table => table.tableName)).toEqual(['First', 'Second']);
        expect(pkg.tables[0].rows).toEqual([{ id: 'a' }]);
        expect((await load({})).tables).toEqual([]);
    });
    it.each(['{', 'null', '{"schema":[],"rows":[null]}', '{"schema":[{}],"rows":[]}'])('rejects invalid table %s', async value =>
        await expect(load({ 'db/Bad.json': value })).rejects.toThrow('db/Bad.json'));
    it('rejects duplicate and unsafe names', async () =>
    {
        await expect(load({ 'db/T.json': valid, 'db/T.JSON': valid })).rejects.toThrow('duplicate');
        await expect(load({ 'db/__proto__.json': valid })).rejects.toThrow('db/__proto__.json');
    });
    it('accepts sparse overlays without schema and rejects bad modes and declared keys', async () =>
    {
        const local = { mergeMode: 'overlay', primaryKey: 'id', rows: [{ id: 'a', image: 'local' }] };
        expect((await load({ 'db/T.json': JSON.stringify(local) })).tables).toEqual([{ ...local, tableName: 'T', schema: [] }]);
        await expect(load({ 'db/T.json': JSON.stringify({ ...local, schema: [], mergeMode: 'merge' }) })).rejects.toThrow('Invalid lookup merge mode');
        await expect(load({ 'db/T.json': JSON.stringify({ ...local, rows: [{ id: 1 }, { id: '1' }] }) })).rejects.toThrow('Duplicate "id"');
    });
});

describe('package assets', () =>
{
    const manifest = JSON.stringify({ packageFormat: 2 });

    it('indexes full image paths and decodes explicit TXT and JSON values', async () =>
    {
        const pkg = await load({
            'manifest.json': manifest,
            'images/one/logo.png': 'first bytes',
            'images/two/logo.png': 'second bytes',
            'values/intro.txt': '  line\n',
            'values/enabled.json': 'false',
            'values/empty.json': 'null',
        });
        expect(pkg.packageFormat).toBe(2);
        expect(pkg.images.map(asset => asset.path)).toEqual(['one/logo.png', 'two/logo.png']);
        expect(pkg.values?.map(entry => [entry.param, entry.value])).toEqual([['intro', '  line\n'], ['enabled', false], ['empty', null]]);
    });

    it('rejects mixed formats, duplicate stems, traversal, and nested value paths', async () =>
    {
        await expect(load({ 'values/text.txt': 'plain' })).rejects.toThrow('packageFormat 2');
        await expect(load({ 'manifest.json': manifest, 'values/text.txt': 'plain', 'values/text.json': '"duplicate"' })).rejects.toThrow('duplicate');
        await expect(load({ 'manifest.json': manifest, 'images/../outside.png': 'bad' })).rejects.toThrow('Invalid package asset path');
        await expect(load({ 'manifest.json': manifest, 'values/folder/text.txt': 'plain' })).rejects.toThrow('Invalid or duplicate');
        await expect(load({ 'manifest.json': manifest, 'images/folder/token.png': 'a', 'images\\folder\\token.png': 'b' })).rejects.toThrow('duplicate');
    });

    it('rejects identical archive entry names before JSZip collapses them', async () =>
    {
        const zip = new JSZip();
        zip.file('form.json', '{"formId":"example","controls":[]}');
        zip.file('images/first.png', 'one');
        zip.file('images/other.png', 'two');
        const bytes = await zip.generateAsync({ type: 'nodebuffer' });
        const original = Buffer.from('images/other.png');
        const renamed = Buffer.from('images/first.png');
        for (let index = bytes.indexOf(original); index >= 0; index = bytes.indexOf(original, index + renamed.length))
            renamed.copy(bytes, index);
        vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => Uint8Array.from(bytes).buffer })));
        await expect(loadFormPackage('duplicate.zip')).rejects.toThrow('duplicate package asset "images/first.png"');
    });
});

it('validates model entries and rejects duplicate IDs within a scope', async () =>
{
    const model = { modelId: 'shared', controls: [{ type: 'text', param: 'name' }] };
    const pkg = await load({ 'models/local.json': JSON.stringify(model), 'models/published.json': JSON.stringify({ ...model, global: true }) });
    expect(pkg.models).toEqual([model]);
    expect(pkg.published?.models).toEqual([model]);
    await expect(load({ 'models/one.json': JSON.stringify(model), 'models/two.json': JSON.stringify(model) })).rejects.toThrow('Duplicate model');
    await expect(load({ 'models/bad.json': JSON.stringify({ ...model, controls: [{ type: 'model', param: 'bad' }] }) })).rejects.toThrow('requires a valid source or inline controls');
});
