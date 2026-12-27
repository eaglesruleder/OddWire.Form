import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetLocalforage } from '../../../__mocks__/localforage';
import { fillSavedLookups, installFormPackage } from '../../_context/installFormPackage';
import { ModelStore } from '../../_context/ModelContext';
import { PackageResourceStore } from '../../_context/PackageResourceStore';
import { completePackageSources } from '../../_context/packageSources';
import type { BundledFormPackage } from '../../settings/FormManager/formPackages';
import type { FormDefinition } from '../../_context/types';
import chapter1 from './forms/oota-session1/5etools.json';
import chapter2 from './forms/oota-session2/5etools.json';
import { resolve5etools } from './packageSource';

vi.mock('localforage');

let release = 0;
let request: { version: string; monsters: unknown[]; spells: unknown[]; encounters?: unknown[] };
const image = { id: 'captured', thumbnail: 'data:image/png;base64,AA==' };
const table = (die: string, heading: string, ...rows: string[][]) => ({ type: 'table', colLabels: [die, heading], rows });
const section = (name: string, ...entries: unknown[]) => ({ type: 'entries', name, entries });
const encounters = [{ base: 'Chapter 2/Creature Encounters|OotA', table: 'creature' }];
const books: Record<string, unknown> =
    {'adventure/adventure-oota.json': { adventureData: [{ data: [
        section('Chapter 2', section('Creature Encounters', 'Intro.', table('d4', 'Encounter', ['1–2', 'Ambushers; reroll if resting'], ['3', 'Mad creature'], ['4', 'Nothing']),
            section('Ambushers', 'Roll a {@dice d6}, see "{@area Fungi|05a|x}".', table('{@dice d6}', 'Encounter', ['1–5', '{@dice 1d4} {@creature Grick||gricks}'], ['6', '1 {@creature grell}'])),
            section('Ambusher Lair', table('d20', 'Discovery', ['1–19', 'None'], ['20', 'A hoard'])),
            section('Mad Creature', 'It raves.', section('Camouflage', 'It hides.')))),
        section('Chapter 16', section('Creature Encounters', table('d4', 'Encounter', ['1–4', 'Demons']))),
        ] }] }
    ,'bestiary/bestiary-mm.json': { monster: [{ name: 'Drow', source: 'MM', ac: [15] }, { name: 'Vrock', source: 'MM', ac: [15] }] }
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

it('builds an encounter table from a book section', async () =>
{
    online();
    const { tables, local } = await resolve5etools({ version: request.version, encounters }, true);
    expect(tables).toEqual([]);
    expect(local[0].rows.map(row => [row.id, row.creatureResult])).toEqual([['1', 'Ambushers'], ['2', 'Ambushers'], ['3', 'Mad creature'], ['4', 'Nothing']]);
    expect(local[0].rows[1]).toMatchObject({
        creatureVariant: { hidden: false, ariaLabel: 'Ambushers (d6)', controls: [{ value: '1d4-gricks', label: '1–5 — 1d4 gricks' }, { value: '1-grell', label: '6 — 1 grell' }] },
        creatureReference: { hidden: false, value: 'Reroll if resting.\n\nRoll a d6, see "Fungi".\n\nAmbusher Lair (d20):\n1–19: None\n20: A hoard' },
    });
    expect(local[0].rows[2]).toMatchObject({ creatureVariant: { hidden: true }, creatureReference: { value: 'It raves.\n\nCamouflage: It hides.' } });
    expect(local[0].rows[3]).toMatchObject({ creatureVariant: { hidden: true }, creatureReference: { hidden: true } });
});

it('rejects encounter requests that do not lead to one table', async () =>
{
    online();
    const resolve = (base: string, table = 'creature') => resolve5etools({ version: request.version, encounters: [{ base, table }] }, true);
    await expect(resolve('Creature Encounters|OotA')).rejects.toThrow('matches 2 sections');
    await expect(resolve('Chapter 2/Nowhere|OotA')).rejects.toThrow('matches 0 sections');
    await expect(resolve('Chapter 2/Creature Encounters|OotA', 'Monster')).rejects.toThrow('encounters[1]');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(resolve('Chapter 2/Creature Encounters|NOPE')).rejects.toThrow('unknown adventure "NOPE"');
});

it('installs without its encounter table, then fills the saved sheet without touching what is on it', async () =>
{
    online(path => path.startsWith('adventure'));
    const { installer, store, pkg } = setup();
    request.encounters = encounters;
    const rows = () => store.read().ch1.local?.tables.find(entry => entry.tableName === 'creature')?.rows;
    await installFormPackage(pkg(), installer);
    expect(rows()).toEqual([]);
    expect(store.read().ch1.pending).toBeDefined();

    online();
    const arrived = vi.fn(async () => undefined);
    await completePackageSources(store, arrived);
    expect(arrived).toHaveBeenCalledExactlyOnceWith('ch1');
    expect(rows()).toHaveLength(4);
    expect(store.read().ch1.pending).toBeUndefined();

    const sheet = { formId: 'ch1', instanceId: 'sheet', controls: [{ param: 'creature', value: '1' }, { param: 'creatureVariant', value: '1-grell' }, { param: 'notes', value: 'mine' }] };
    const controls = [{ type: 'dropdown' as const, param: 'creature', dbOptions: { table: 'creature', valueParam: 'id', labelParam: 'label', fill: true } }];
    const filled = fillSavedLookups(sheet, controls, Object.fromEntries(store.read().ch1.local!.tables.map(entry => [entry.tableName, entry])), {});
    const value = (param: string) => filled.controls.find(control => control.param === param);
    expect(value('creatureResult')).toMatchObject({ value: 'Ambushers' });
    expect(value('creatureVariant')).toMatchObject({ value: '1-grell', hidden: false });
    expect(value('notes')).toMatchObject({ value: 'mine' });

    // an update that cannot reach the book keeps the rows
    request = { ...request, version: `v0.${release++}` };
    online(path => path.startsWith('adventure'));
    await installFormPackage(pkg(), installer);
    expect(rows()).toHaveLength(4);
});

it('reads the Chapter 2 request', async () =>
{
    const { local, missing } = await resolve5etools(chapter2, false);
    expect(local.map(entry => entry.tableName)).toEqual(['terrain', 'creature']);
    expect(missing).toHaveLength(11);
});

it('names every Chapter 1 monster and spell without the network', async () =>
{
    const { tables, missing } = await resolve5etools(chapter1, false);
    expect(tables.map(table => table.rows.length)).toEqual([21, 30]);
    expect(missing).toHaveLength(51);
    expect(new Set(tables[0].rows.map(row => row.monster)).size).toBe(21);
    expect(tables[0].rows).toContainEqual(expect.objectContaining({ monster: 'Jorlan Duskryn', name: 'Jorlan Duskryn' }));
});
