import { spellKey } from './spellMapper';
import { spellSets } from './spellSets';
import { deTag } from './spellText';

export type SpellRef = { name: string; source: string; note?: string };
type SpellRefRow = { controls: { param: string; value: unknown }[] };

const DEFAULT_SOURCE = 'PHB';   // what an untagged 5etools spell reference means
const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'via', 'with', 'without']);

// Intent: monster entries name spells in lower case; the Spell table is keyed by the printed title
export const spellTitle = (name: string): string =>
    name.trim().toLowerCase().split(/\s+/)
        .map((word, index) => index > 0 && SMALL_WORDS.has(word) ? word : word.replace(/(^|[/-])([a-z])/g, (_match, lead: string, letter: string) => lead + letter.toUpperCase()))
        .join(' ');

// Intent: "{@spell levitate|XGE} (self only)" or already de-tagged "levitate (self only)" -> a table reference plus its note
export function parseSpellRef(text: string): SpellRef | undefined
{
    const [, name, source, rest] = text.match(/\{@spell ([^}|]+)(?:\|([^}|]*))?[^}]*\}(.*)/s) ?? plainRef(text);
    if (!name?.trim())
        return undefined;

    const note = deTag(rest ?? '').trim().replace(/^\((.*)\)$/s, '$1');
    return { name: spellTitle(name), source: canonicalSource(source), ...(note ? { note } : {}) };
}

// Intent: one row of a spells looper: a dnd5e.spell model that stores only its key, name and any note
export const spellRow = (ref: SpellRef): SpellRefRow =>
    ({ controls: [{ param: 'spell', value: { controls:
        [{ param: 'spell', value: spellKey(ref) }
        ,{ param: 'name', value: ref.name }
        ,...(ref.note ? [{ param: 'usage', value: ref.note }] : [])
        ] } }] });

function plainRef(text: string): (string | undefined)[]
{
    const [, name, rest] = text.match(/^([^({*]+)(.*)/s) ?? [];
    return [text, name, undefined, rest];
}

function canonicalSource(source: string | undefined): string
{
    if (!source)
        return DEFAULT_SOURCE;

    return spellSets.find(set => set.source.toLowerCase() === source.toLowerCase())?.source ?? source;
}
