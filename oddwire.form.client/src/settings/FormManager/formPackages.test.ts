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
});
