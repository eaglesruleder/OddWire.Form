import type { ControlDef } from '../../_components/controllist';
import type { LookupTable } from '../../_context/types';
import type { PackageModResult } from '../../settings/FormManager/packageMods';
import { mapMonster, MONSTER_KEY, MONSTER_SCHEMA, MONSTER_TABLE } from './monsterMapper';
import { monsterSets } from './monsterSets';
import { mapSpell, SPELL_KEY, SPELL_SCHEMA, SPELL_TABLE, spellKey } from './spellMapper';
import { spellSets } from './spellSets';

type Row = Record<string, unknown>;
type Entry = { name: string; source: string; overrides: Row };
type Kind<T extends { name: string }> =
    {table: string
    ,key: string
    ,schema: ControlDef[]
    ,sets: { source: string; load: (version?: string) => Promise<T[]> }[]
    ,map: (item: T) => Row
    ,stub: (entry: Entry) => Row   // what a row still is before its data arrives
    ,rekey: (overrides: Row) => Row
    };

const MONSTERS: Kind<Parameters<typeof mapMonster>[0]> =
    {table: MONSTER_TABLE
    ,key: MONSTER_KEY
    ,schema: MONSTER_SCHEMA
    ,sets: monsterSets
    ,map: monster => mapMonster(monster)
    ,stub: ({ name }) => ({ [MONSTER_KEY]: name, name })
    // Intent: a renamed monster is its own dropdown choice, not a relabelled copy of its base
    ,rekey: ({ name }) => typeof name === 'string' ? { [MONSTER_KEY]: name } : {}
    };

const SPELLS: Kind<Parameters<typeof mapSpell>[0]> =
    {table: SPELL_TABLE
    ,key: SPELL_KEY
    ,schema: SPELL_SCHEMA
    ,sets: spellSets
    ,map: spell => mapSpell(spell)
    ,stub: ({ name, source }) => ({ [SPELL_KEY]: spellKey({ name, source }), name })
    ,rekey: () => ({})
    };

// Intent: a package's 5etools.json -> published Monster / Spell tables. Without the network (or when a book fails to download)
// each affected row still carries its name and overrides, and is reported as missing so the app can finish it later.
export async function resolve5etools(request: unknown, online: boolean): Promise<PackageModResult>
{
    if (!isRecord(request))
        throw new Error('expected an object');
    const { version, monsters, spells, ...unknown } = request;
    if (Object.keys(unknown).length > 0)
        throw new Error(`unknown entry "${Object.keys(unknown)[0]}"`);
    if (typeof version !== 'string' || !/^\w[\w.-]*$/.test(version))
        throw new Error('"version" must name a 5etools release, such as "v2.42.1"');

    const resolved = await Promise.all(
        [...(monsters === undefined ? [] : [resolveKind(MONSTERS, entriesOf('monsters', monsters), version, online)])
        ,...(spells === undefined ? [] : [resolveKind(SPELLS, entriesOf('spells', spells), version, online)])
        ]);
    return { tables: resolved.map(result => result.table), missing: resolved.flatMap(result => result.missing) };
}

async function resolveKind<T extends { name: string }>(kind: Kind<T>, entries: Entry[], version: string, online: boolean)
    : Promise<{ table: LookupTable; missing: PackageModResult['missing'] }>
{
    const books = new Map<string, T[] | undefined>();
    await Promise.all([...new Set(entries.map(entry => entry.source))].map(async source =>
    {
        const set = kind.sets.find(candidate => sameName(candidate.source, source));
        if (!set)
            throw new Error(`unknown source "${source}" for ${kind.table}`);
        if (online)
            books.set(source, await set.load(version).catch(error =>
            {
                console.warn(`Could not fetch ${kind.table} data from "${source}"`, error);
                return undefined;
            }));
    }));

    const missing: PackageModResult['missing'] = [];
    const rows = entries.map(entry =>
    {
        const book = books.get(entry.source);
        const item = book?.find(candidate => sameName(candidate.name, entry.name));
        if (book && !item)
            throw new Error(`"${entry.name}" is not in ${entry.source}`);

        const row = { ...(item ? kind.map(item) : kind.stub(entry)), ...kind.rekey(entry.overrides), ...entry.overrides };
        if (!item)
            missing.push({ table: kind.table, key: String(row[kind.key]) });
        return row;
    });
    return { table: { tableName: kind.table, primaryKey: kind.key, mergeMode: 'overlay', schema: kind.schema, rows }, missing };
}

function entriesOf(list: string, value: unknown): Entry[]
{
    if (!Array.isArray(value))
        throw new Error(`"${list}" must be a list`);

    return value.map((item: unknown, index) =>
    {
        const { base, overrides = {}, ...unknown } = isRecord(item) ? item : { base: item };
        const [, name, source] = typeof base === 'string' ? base.match(/^([^|]+)\|([^|]+)$/) ?? [] : [];
        if (!name || !source || !isRecord(overrides) || Object.keys(unknown).length > 0)
            throw new Error(`${list}[${index + 1}] must be "Name|SOURCE" or { "base": "Name|SOURCE", "overrides": { ... } }`);
        return { name: name.trim(), source: source.trim(), overrides };
    });
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const isRecord = (value: unknown): value is Row =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
