import type { ControlDef } from '../../_components/controllist';
import type { LookupTable } from '../../_context/types';
import { deTag } from './spellText';
import { fetchUpstream } from './upstream';

type Node = { type?: string; name?: string; entries?: Entry[]; colLabels?: string[]; rows?: unknown[][] };
type Entry = string | Node;
type Section = Node & { name: string; entries: Entry[] };
type RollRow = { from: number; to: number; range: string; text: string };

export async function fetchAdventure(source: string, version: string): Promise<Node[]>
{
    const file = await fetchUpstream<{ adventureData: { data: Node[] }[] }>(`adventure/adventure-${source.toLowerCase()}.json`, version);
    return file.adventureData.flatMap(adventure => adventure.data);
}

// Intent: a book's roll table plus the sections it points at -> one row per die face: <table>Result, the section's own roll
// table as <table>Variant options, and its prose as <table>Reference
export function mapEncounters(book: Node[], path: string, table: string): LookupTable
{
    const section = findSection(book, path.split('/').map(name => name.trim()));
    const roll = section.entries.find(isRollTable);
    if (!roll)
        throw new Error(`"${path}" has no roll table`);

    const results = rollRows(roll).map(row =>
    {
        // "Ambushers; reroll this encounter if..." -> the result, and a note that leads its text
        const [result, note] = row.text.split(/;\s*(.*)/s);
        return { ...row, result, note };
    });
    const names = new Set(results.map(row => normalise(row.result)));

    return {
        ...emptyEncounters(table),
        rows: results.flatMap(({ from, to, result, note }) =>
        {
            const columns = describe(table, result, note, sectionsOf(section, result, names));
            return Array.from({ length: to - from + 1 }, (_, index) => ({ id: String(from + index), label: String(from + index), ...columns }));
        }),
    };
}

export function emptyEncounters(table: string): LookupTable
{
    const schema: ControlDef[] = ['id', 'label', `${table}Variant`, `${table}Reference`, `${table}Result`]
        .map(param => ({ type: 'text', param, label: param }));
    return { tableName: table, schema, rows: [] };
}

function describe(table: string, result: string, note: string | undefined, sections: Section[]): Record<string, unknown>
{
    const text = note ? [`${note[0].toUpperCase()}${note.slice(1)}.`] : [];
    let variant: Record<string, unknown> = { hidden: true, value: '', controls: [], ariaLabel: `${table[0].toUpperCase()}${table.slice(1)} variant` };

    for (const section of sections)
        for (const entry of section.entries)
        {
            if (typeof entry === 'string')
                text.push(deTag(entry));
            else if (isRollTable(entry))
            {
                const [die, heading] = entry.colLabels.map(deTag);
                if (heading === 'Encounter')
                    variant =
                        {hidden: false
                        ,value: ''
                        ,controls: rollRows(entry).map(row => ({ value: slug(row.text), label: `${row.range} — ${row.text}` }))
                        ,ariaLabel: `${section.name} (${die})`
                        };
                else
                    text.push([`${section.name} (${die}):`, ...rollRows(entry).map(row => `${row.range}: ${row.text}`)].join('\n'));
            }
            else if (isSection(entry))
                text.push(`${entry.name}: ${entry.entries.filter(line => typeof line === 'string').map(deTag).join('\n\n')}`);
        }

    return {
        [`${table}Result`]: result,
        [`${table}Variant`]: variant,
        [`${table}Reference`]: { value: text.join('\n\n'), hidden: text.length === 0 },
    };
}

// Intent: the section named after the result, and the unnamed-by-the-table ones after it ("Boneyard" -> "Boneyard Encounter")
function sectionsOf(parent: Section, result: string, names: Set<string>): Section[]
{
    const sections = parent.entries.filter(isSection);
    const start = sections.findIndex(section => normalise(section.name) === normalise(result));
    if (start < 0)
        return [];

    const end = sections.findIndex((section, index) => index > start && names.has(normalise(section.name)));
    return sections.slice(start, end < 0 ? undefined : end);
}

// Intent: "Chapter/Section" — names repeat across a book, so a path must lead to exactly one place
function findSection(book: Node[], path: string[]): Section
{
    const found: Section[] = [];
    const walk = (nodes: Entry[], remaining: string[]): void =>
    {
        for (const node of nodes)
        {
            if (typeof node === 'string')
                continue;
            const matches = isSection(node) && normalise(node.name) === normalise(remaining[0]);
            if (matches && remaining.length === 1)
                found.push(node);
            else
                walk(node.entries ?? [], matches ? remaining.slice(1) : remaining);
        }
    };
    walk(book, path);

    if (found.length !== 1)
        throw new Error(`"${path.join('/')}" matches ${found.length} sections; it must match exactly one`);
    return found[0];
}

function rollRows(table: Node): RollRow[]
{
    return (table.rows ?? []).map(([range, text]) =>
    {
        const [, from, to = from] = String(range).match(/^(\d+)(?:[–-](\d+))?$/) ?? [];
        if (!from || typeof text !== 'string')
            throw new Error(`cannot read the roll "${String(range)}"`);
        // a d100 table writes 100 as 00
        return { from: Number(from) || 100, to: Number(to) || 100, range: String(range), text: deTag(text) };
    });
}

const isRollTable = (entry: Entry): entry is Node & { colLabels: string[] } =>
    typeof entry !== 'string' && entry.type === 'table' && /^d\d+$/.test(deTag(entry.colLabels?.[0] ?? ''));

const isSection = (entry: Entry): entry is Section =>
    typeof entry !== 'string' && entry.name !== undefined && Array.isArray(entry.entries);

const normalise = (name: string): string => name.trim().toLowerCase();

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
