import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetLocalforage } from '../../../__mocks__/localforage';
import { installFormPackage } from '../../_context/installFormPackage';
import { ModelStore } from '../../_context/ModelContext';
import { PackageResourceStore } from '../../_context/PackageResourceStore';
import { completePackageSources } from '../../_context/packageSources';
import type { BundledFormPackage } from '../../settings/FormManager/formPackages';
import type { FormDefinition } from '../../_context/types';
import chapter1 from './forms/oota-session1/5etools.json';
import { resolve5etools } from './packageSource';

vi.mock('localforage');

let release = 0;
let request: { version: string; monsters: unknown[]; spells: unknown[] };
const image = { id: 'captured', thumbnail: 'data:image/png;base64,AA==' };
const books: Record<string, unknown> =
    {'bestiary/bestiary-mm.json': { monster: [{ name: 'Drow', source: 'MM', ac: [15] }, { name: 'Vrock', source: 'MM', ac: [15] }] }
    ,'spells/spells-phb.json': { spell: [{ name: 'Web', source: 'PHB', level: 2, school: 'C', time: [{ number: 1, unit: 'action' }], range: { type: 'point' }, duration: [{ type: 'instant' }], entries: ['Sticky.'] }] }
    ,'spells/sources.json': { PHB: { Web: { class: [{ name: 'Wizard', source: 'PHB' }] } } }
    };
const online = (down: (path: string) => boolean = () => false) => vi.stubGlobal('fetch', vi.fn(async (url: string) =>
{
    const path = Object.keys(books).find(entry => url.endsWith(`/${request.version}/data/${entry}`));
    if (!path || down(path))
        throw new TypeError('Failed to fetch');
    return { ok: true, json: async () => structuredClone(books[path]) };
}));

beforeEach(() =>
{
    __resetLocalforage();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // a release of its own per test, since downloads are cached by release
    request = { version: `v0.${release++}`, monsters: ['Vrock|MM', { base: 'Drow|MM', overrides: { name: 'Jorlan', ac: '18' } }], spells: ['Web|PHB'] };
});
afterEach(() => vi.unstubAllGlobals());

function setup(deferFetches = false)
{
    const installer = {
        models: new ModelStore(new PackageResourceStore()),
        lookup: { listTables: () => [], deleteScope: vi.fn() },
        saveForm: vi.fn(async (form: FormDefinition) => form.formId),
        saveInstance: vi.fn(),
        saveTemplate: vi.fn(),
        images: { saveImage: vi.fn() },
        deferFetches,
    };
    const store = installer.models.resources;
    const rows = (table: string) => store.read().ch1.published.tables.find(entry => entry.tableName === table)?.rows;
    const pkg = (): BundledFormPackage => ({ form: { formId: 'ch1', controls: [] }, tables: [], models: [], images: [], instances: [], mods: { '5etools': request } });
    return { installer, store, rows, pkg };
}

it('turns a request into published tables, renaming and overriding a base monster', async () =>
{
    online();
    const { installer, store, rows, pkg } = setup();
    await installFormPackage(pkg(), installer);

    expect(rows('Monster')).toMatchObject([{ monster: 'Vrock', name: 'Vrock', ac: '15' }, { monster: 'Jorlan', name: 'Jorlan', ac: '18', source: 'Monster Manual' }]);
    expect(rows('Spell')).toMatchObject([{ spell: 'Web (PHB)', level: 'Level 2', classes: 'Wizard' }]);
    expect(store.read().ch1.pending).toBeUndefined();
});

it('installs offline with names and overrides, then completes once the data can be fetched', async () =>
{
    online(() => true);
    const { installer, store, rows, pkg } = setup();
    request.monsters = ['Vrock|MM', { base: 'Drow|MM', overrides: { name: 'Jorlan', image } }];
    await installFormPackage(pkg(), installer);
    expect(rows('Monster')).toEqual([{ monster: 'Vrock', name: 'Vrock' }, { monster: 'Jorlan', name: 'Jorlan', image }]);
    expect(store.read().ch1.pending).toBeDefined();

    online(path => path.startsWith('spells'));
    await completePackageSources(store);
    expect(rows('Monster')).toMatchObject([{ ac: '15' }, { monster: 'Jorlan', ac: '15', image }]);
    expect(rows('Spell')).toEqual([{ spell: 'Web (PHB)', name: 'Web' }]);
    expect(store.read().ch1.pending).toBeDefined();

    online();
    await completePackageSources(store);
    expect(rows('Spell')).toMatchObject([{ level: 'Level 2' }]);
    expect(store.read().ch1.pending).toBeUndefined();
});

it('keeps captured package images when a deferred install completes', async () =>
{
    online();
    const { installer, store, rows, pkg } = setup(true);
    request.monsters = [{ base: 'Vrock|MM', overrides: { image: { src: 'vrock.png' } } }];
    await installFormPackage(pkg(), installer);
    expect(fetch).not.toHaveBeenCalled();
    // as preparePackageAssets leaves it in a format 2 package
    const snapshot = store.read().ch1;
    await store.write({ ch1: { ...snapshot, published: { ...snapshot.published, tables: snapshot.published.tables.map(table =>
        table.tableName === 'Monster' ? { ...table, rows: [{ ...table.rows[0], image }] } : table) } } });

    await completePackageSources(store);
    expect(rows('Monster')).toMatchObject([{ monster: 'Vrock', ac: '15', image }]);
});

it('keeps the installed data when an update cannot reach 5etools', async () =>
{
    online();
    const { installer, store, rows, pkg } = setup();
    await installFormPackage(pkg(), installer);

    request = { ...request, version: `v0.${release++}`, monsters: ['Vrock|MM', { base: 'Drow|MM', overrides: { name: 'Jorlan', ac: '20' } }] };
    online(() => true);
    await installFormPackage(pkg(), installer);
    expect(rows('Monster')).toMatchObject([{ ac: '15' }, { ac: '20', source: 'Monster Manual' }]);
    expect(store.read().ch1.pending).toBeDefined();
});

it('rejects requests that cannot be meant', async () =>
{
    online();
    const resolve = (change: object) => resolve5etools({ ...request, ...change }, true);
    await expect(resolve({ monsters: ['Vrok|MM'] })).rejects.toThrow('"Vrok" is not in MM');
    await expect(resolve({ monsters: ['Vrock|NOPE'] })).rejects.toThrow('unknown source "NOPE"');
    await expect(resolve({ monsters: ['Vrock'] })).rejects.toThrow('monsters[1]');
    await expect(resolve({ monsters: [{ base: 'Vrock|MM', override: {} }] })).rejects.toThrow('monsters[1]');
    await expect(resolve({ version: '../evil' })).rejects.toThrow('"version"');
    await expect(resolve({ monster: [] })).rejects.toThrow('unknown entry "monster"');
});

it('names every Chapter 1 monster and spell without the network', async () =>
{
    const { tables, missing } = await resolve5etools(chapter1, false);
    expect(tables.map(table => table.rows.length)).toEqual([21, 30]);
    expect(missing).toHaveLength(51);
    expect(new Set(tables[0].rows.map(row => row.monster)).size).toBe(21);
    expect(tables[0].rows).toContainEqual(expect.objectContaining({ monster: 'Jorlan Duskryn', name: 'Jorlan Duskryn' }));
});
