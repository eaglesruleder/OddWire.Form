import { spellKey } from './spellMapper';
import { spellSets } from './spellSets';

export type SpellRef = { name: string; source: string; usage: string };
type SpellRefRow = { controls: { param: string; value: unknown }[] };

const DEFAULT_SOURCE = 'PHB';   // what an untagged 5etools spell reference means
const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'via', 'with', 'without']);

// Intent: monster entries name spells in lower case; the Spell table is keyed by the printed title
export const spellTitle = (name: string): string =>
    name.trim().toLowerCase().split(/\s+/)
        .map((word, index) => index > 0 && SMALL_WORDS.has(word) ? word : word.replace(/(^|[/-])([a-z])/g, (_match, lead: string, letter: string) => lead + letter.toUpperCase()))
        .join(' ');

// Intent: "{@spell levitate|XGE} (self only)" or already de-tagged "levitate (self only)" -> a table reference; the note joins the usage
export function parseSpellRef(text: string, usage: string): SpellRef | undefined
{
    const tagged = text.match(/\{@spell ([^}|]+)(?:\|([^}|]*))?[^}]*\}(.*)/);
    const plain = text.match(/^([^({]+)(.*)/);
    const [, name, source, rest] = tagged ?? (plain ? [text, plain[1], '', plain[2]] : []);
    if (!name?.trim())
        return undefined;

    const note = rest?.match(/\(((?:[^()]|\{@[^}]*\})+)\)/)?.[1].replace(/\{@\w+ ([^}|]+)[^}]*\}/g, '$1');
    return { name: spellTitle(name), source: canonicalSource(source), usage: note ? `${usage}, ${note}` : usage };
}

export const usageAtWill = 'At will';
export const usageDaily = (frequency: string): string => `${parseInt(frequency, 10)}/day${frequency.endsWith('e') ? ' each' : ''}`;
export const usageLevel = (level: string): string => level === '0' ? 'Cantrip' : `Level ${level}`;

// Intent: rows for a statblock's spellList looper — each holds one dnd5e.spell model that stores only its key, name and usage
export const spellListRows = (refs: SpellRef[]): SpellRefRow[] =>
    refs.map(ref =>
        ({ controls: [{ param: 'spell', value: { controls:
            [{ param: 'spell', value: spellKey(ref) }
            ,{ param: 'name', value: ref.name }
            ,{ param: 'usage', value: ref.usage }
            ] } }] }));

function canonicalSource(source: string | undefined): string
{
    if (!source)
        return DEFAULT_SOURCE;

    return spellSets.find(set => set.source.toLowerCase() === source.toLowerCase())?.source ?? source;
}
