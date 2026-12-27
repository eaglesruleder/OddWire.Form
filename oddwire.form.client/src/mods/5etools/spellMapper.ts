import type { ControlDef } from '../../_components/controllist';

import { deTag, entriesToText } from './spellText';
import type { SpellEntry } from './spellText';

// Intent: the lookup table the spell-card form binds to (dropdown valueParam + labelParam 'spell')
export const SPELL_TABLE = 'Spell';
export const SPELL_KEY = 'spell';

type SpellTime = { number?: number; unit: string; condition?: string; note?: string };
type SpellRange = { type: string; distance?: { type: string; amount?: number } };
type SpellDuration =
    {type: string
    ,duration?: { type: string; amount?: number; upTo?: boolean }
    ,concentration?: boolean
    ,ends?: string[]
    ,condition?: string
    };

// Intent: loose view of a 5etools spell — only the fields the card reads. Schema: TheGiddyLimit/5etools-utils schema/site/spells/spells.json
export type RawSpell =
    {name: string
    ,source: string
    ,page?: number
    ,level: number
    ,school: string
    ,meta?: { ritual?: boolean }
    ,time: SpellTime[]
    ,range: SpellRange
    ,components?: { v?: boolean; s?: boolean; m?: boolean | string | { text: string }; r?: boolean }
    ,duration: SpellDuration[]
    ,entries: SpellEntry[]
    ,entriesHigherLevel?: SpellEntry[]
    ,damageInflict?: string[]
    ,savingThrow?: string[]
    ,spellAttack?: string[]
    ,miscTags?: string[]
    ,classes?: string[]   // joined on by spellSets, not part of the upstream spell object
    };

type ControlPatch = { hidden: boolean; value: string; rows?: number };

export type SpellRow = Record<string, unknown>;
export type SpellImportOptions = { collection?: string };

// Intent: 2014 and 2024 books reuse the same spell names, so the key carries the source; it doubles as the dropdown label
export const spellKey = (spell: Pick<RawSpell, 'name' | 'source'>): string =>
    `${spell.name} (${spell.source})`;

// #region Mapper

// Intent: one 5etools spell → one flat, de-tagged Spell row. Columns match the spell-card form params for dbOptions.fill.
export function mapSpell(s: RawSpell, options: SpellImportOptions = {}): SpellRow
{
    return (
        {spell: spellKey(s)
        ,name: s.name
        // Intent: update-only — omit the key when empty so fill preserves an existing instance's collection
        ,...(options.collection ? { collection: options.collection } : {})
        ,level: s.level === 0 ? 'Cantrip' : `Level ${s.level}`
        ,school: SCHOOL[s.school] ?? s.school
        ,castingTime: s.time.map(timeToText).join(' or ')
        ,ritual: s.meta?.ritual === true
        ,range: rangeToText(s.range)
        ,components: componentsToText(s.components)
        ,duration: s.duration.map(durationToText).join(' or ')
        ,concentration: s.duration.some(duration => duration.concentration)
        ,attackSave: attackSaveToText(s)
        ,effect: effectToText(s)
        ,trigger: hideWhenEmpty(s.time.map(time => deTag(time.condition ?? '').replace(/^which you take /, '')).filter(Boolean).join('\n'))
        ,material: hideWhenEmpty(materialToText(s.components?.m), HALF_CELL)
        ,description: textBlock(entriesToText(s.entries))
        ,higherLevel: hideWhenEmpty(higherLevelToText(s.entriesHigherLevel))
        ,classes: (s.classes ?? []).join(', ')
        ,source: s.page ? `${s.source} p${s.page}` : s.source
        });
}

export const mapSpells = (raw: RawSpell[], options: SpellImportOptions = {}): SpellRow[] =>
    raw.map(spell => mapSpell(spell, options));

// #endregion

// #region Field flatteners

const SCHOOL: Record<string, string> =
    {A: 'Abjuration'
    ,C: 'Conjuration'
    ,D: 'Divination'
    ,E: 'Enchantment'
    ,V: 'Evocation'
    ,I: 'Illusion'
    ,N: 'Necromancy'
    ,T: 'Transmutation'
    ,P: 'Psychic'
    };

const ATTACK: Record<string, string> = { M: 'Melee attack', R: 'Ranged attack', O: 'Spell attack' };
const ENDS: Record<string, string> = { dispel: 'dispelled', trigger: 'triggered', discharge: 'discharged' };

const plural = (amount: number, unit: string): string =>
    `${amount} ${unit}${amount === 1 ? '' : 's'}`;

function timeToText(time: SpellTime): string
{
    if (time.unit === 'special')
        return 'Special';

    const unit = time.unit === 'bonus' ? 'bonus action' : time.unit;

    return plural(time.number ?? 1, unit) + (time.note ? ` (${deTag(time.note)})` : '');
}

function rangeToText(range: SpellRange): string
{
    const distance = range.distance;

    if (!distance)
        return cap(range.type);

    // Intent: 5etools models an area that starts at the caster as a non-point range, e.g. cone/feet/60
    if (range.type !== 'point')
        return `Self (${areaToText(range.type, distance.type, distance.amount ?? 0)})`;

    switch (distance.type)
    {
        case 'plane':  return 'Unlimited on the same plane';
        case 'feet':   return distance.amount === 1 ? '1 foot' : `${distance.amount} feet`;
        case 'miles':
        case 'yards':  return plural(distance.amount ?? 0, distance.type.slice(0, -1));
        default:       return cap(distance.type);       // self / touch / sight / unlimited
    }
}

function areaToText(shape: string, unit: string, amount: number): string
{
    const size = `${amount}-${unit === 'feet' ? 'foot' : unit.replace(/s$/, '')}`;

    return shape === 'sphere' || shape === 'hemisphere' || shape === 'cylinder'
    ?   `${size}-radius ${shape}`
    :   `${size} ${shape}`;
}

function componentsToText(components: RawSpell['components']): string
{
    return [components?.v && 'V', components?.s && 'S', components?.m && 'M', components?.r && 'R']
        .filter(Boolean)
        .join(', ');
}

function materialToText(material: NonNullable<RawSpell['components']>['m']): string
{
    if (material == null || typeof material === 'boolean')
        return '';

    return deTag(typeof material === 'string' ? material : material.text);
}

function durationToText(entry: SpellDuration): string
{
    const suffix = entry.condition ? ` (${deTag(entry.condition)})` : '';

    if (entry.type === 'instant')
        return `Instantaneous${suffix}`;

    if (entry.type === 'permanent')
        return entry.ends
        ?   `Until ${entry.ends.map(end => ENDS[end] ?? end).join(' or ')}${suffix}`
        :   `Permanent${suffix}`;

    if (!entry.duration)
        return `${cap(entry.type)}${suffix}`;

    const length = plural(entry.duration.amount ?? 1, entry.duration.type);

    return (entry.concentration || entry.duration.upTo ? `Up to ${length}` : length) + suffix;
}

function attackSaveToText(s: RawSpell): string
{
    const attacks = (s.spellAttack ?? []).map(code => ATTACK[code] ?? code);
    const saves = (s.savingThrow ?? []).map(ability => ability.slice(0, 3).toUpperCase());

    return [...attacks, ...(saves.length > 0 ? [`${saves.join('/')} save`] : [])].join(', ');
}

// Intent: headline number for the card — the first damage roll, else the first roll of a healing spell; blank for utility spells
function effectToText(s: RawSpell): string
{
    const raw = JSON.stringify(s.entries);
    const damage = raw.match(/\{@damage ([^}|]+)[^}]*\}(?:\s+(\w+) damage)?/);

    if (damage)
    {
        const named = damage[2]?.toLowerCase();
        const type = named && s.damageInflict?.includes(named) ? named : (s.damageInflict ?? []).join('/');

        return `${damage[1]} ${type}`.trim();
    }

    const healing = s.miscTags?.includes('HL') ? raw.match(/\{@dice ([^}|]+)/) : null;
    return healing ? `${healing[1]} healing` : '';
}

// Intent: the field label already says "At Higher Levels", so unwrap the single named block upstream puts around it
function higherLevelToText(entries: SpellEntry[] | undefined): string
{
    return entriesToText((entries ?? []).flatMap(entry =>
        typeof entry !== 'string' && entry.type === 'entries' && entry.entries
        ?   entry.entries
        :   [entry]));
}

// Intent: an empty value is written as well as hidden — hidden controls still export, so a stale value would reach the PDF
const hideWhenEmpty = (value: string, fit = FULL_WIDTH): ControlPatch =>
    value ? { hidden: false, ...textBlock(value, fit) } : { hidden: true, value: '' };

const textBlock = (value: string, fit = FULL_WIDTH): { value: string; rows: number } =>
    ({ value, rows: rowsFor(value, fit) });

// Intent: approximate characters per line for the field's width on the card, and the tallest it may open
type TextFit = { chars: number; maxRows: number };
const FULL_WIDTH: TextFit = { chars: 80, maxRows: 20 };
const HALF_CELL: TextFit = { chars: 22, maxRows: 6 };   // half the card, less an inline label

// Intent: spell paragraphs are long single lines, so estimate wrapping rather than count newlines
const rowsFor = (value: string, { chars, maxRows }: TextFit): number =>
    Math.min(maxRows, value.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / chars)), 0));

const cap = (s: string): string => s ? s[0].toUpperCase() + s.slice(1) : s;

// #endregion

// #region Table schema

const SPELL_COLUMNS: { param: string; label: string; type?: 'checkbox' }[] =
    [{ param: 'spell', label: 'Key' }
    ,{ param: 'name', label: 'Name' }
    ,{ param: 'collection', label: 'Collection' }
    ,{ param: 'level', label: 'Level' }
    ,{ param: 'school', label: 'School' }
    ,{ param: 'castingTime', label: 'Casting Time' }
    ,{ param: 'ritual', label: 'Ritual', type: 'checkbox' }
    ,{ param: 'range', label: 'Range' }
    ,{ param: 'components', label: 'Components' }
    ,{ param: 'duration', label: 'Duration' }
    ,{ param: 'concentration', label: 'Concentration', type: 'checkbox' }
    ,{ param: 'attackSave', label: 'Attack / Save' }
    ,{ param: 'effect', label: 'Effect' }
    ,{ param: 'trigger', label: 'Trigger' }
    ,{ param: 'material', label: 'Material' }
    ,{ param: 'description', label: 'Description' }
    ,{ param: 'higherLevel', label: 'At Higher Levels' }
    ,{ param: 'classes', label: 'Classes' }
    ,{ param: 'source', label: 'Source' }
    ];

export const SPELL_SCHEMA: ControlDef[] =
    SPELL_COLUMNS.map(column => ({ type: 'text', ...column } as ControlDef));

// #endregion
