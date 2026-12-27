import { parseSpellRef, spellRow } from './spellRefs';
import type { SpellRef } from './spellRefs';

// Intent: 5etools files a caster's spells under these keys; each frequency/level inside becomes one titled group
export type SpellcastingEntry =
    {name?: string
    ,type?: string
    ,ability?: string
    ,headerEntries?: unknown[]
    ,footerEntries?: unknown[]
    ,will?: unknown[]
    ,spells?: Record<string, { slots?: number; lower?: number; spells?: unknown[] }>
    ,[key: string]: unknown
    };

type Row = { controls: { param: string; value: unknown }[] };
export type SpellGroup = { label: string; kind: string; level?: string; slots?: string; spells: Row[] };

const DETAILS = new Set(['name', 'type', 'ability', 'headerEntries', 'footerEntries', 'hidden', 'displayAs', 'chargesItem', 'spells']);

const each = (frequency: string): string => frequency.endsWith('e') ? ' each' : '';
const count = (frequency: string): number => parseInt(frequency, 10);
const per = (period: string) => (frequency: string): string => `${count(frequency)}/${period}${each(frequency)}`;

const FREQUENCY_LABELS: Record<string, (frequency: string) => string> =
    {daily: per('day')
    ,rest: per('rest')
    ,restLong: per('long rest')
    ,weekly: per('week')
    ,monthly: per('month')
    ,yearly: per('year')
    ,recharge: frequency => count(frequency) < 6 ? `Recharge ${count(frequency)}–6` : 'Recharge 6'
    ,charges: frequency => `${count(frequency)} charge${count(frequency) === 1 ? '' : 's'}${each(frequency)}`
    ,legendary: frequency => count(frequency) === 1 ? 'Legendary action' : `Legendary action (costs ${count(frequency)})`
    };

const LIST_LABELS: Record<string, string> = { will: 'At will', constant: 'Constant', ritual: 'Rituals' };

export const levelLabel = (level: string, lower?: number): string =>
    level === '0' ? 'Cantrips' : lower && String(lower) !== level ? `Level ${lower}–${level}` : `Level ${level}`;
export const listLabel = (kind: string): string => LIST_LABELS[kind] ?? titled(kind);
export const frequencyLabel = (kind: string, frequency: string): string =>
    FREQUENCY_LABELS[kind]?.(frequency) ?? `${titled(kind)} ${frequency}`;

// Intent: unknown keys still get a titled group, so a new 5etools frequency is never lost silently
export function spellGroups(entry: SpellcastingEntry): SpellGroup[]
{
    const groups: SpellGroup[] = [];
    for (const [kind, value] of Object.entries(entry))
    {
        if (DETAILS.has(kind) || !value || typeof value !== 'object')
            continue;

        if (Array.isArray(value))
            groups.push({ label: listLabel(kind), kind, spells: rows(value) });
        else
            // Intent: most uses first, as 5etools prints them; object key order would mix them
            for (const [frequency, spells] of Object.entries(value).sort(([a], [b]) => count(b) - count(a)))
                if (Array.isArray(spells))
                    groups.push({ label: frequencyLabel(kind, frequency), kind, spells: rows(spells) });
    }

    for (const [level, slot] of Object.entries(entry.spells ?? {}))
        groups.push(
            {label: levelLabel(level, slot.lower)
            ,kind: 'slots'
            ,level
            ,slots: slot.slots != null ? String(slot.slots) : undefined
            ,spells: rows(slot.spells ?? [])
            });

    return groups.filter(group => group.spells.length > 0 || group.slots);
}

// Intent: rows for a statblock's spellGroups looper; empty details are left out so the instance stays sparse
export const spellGroupRows = (groups: SpellGroup[]): Row[] =>
    groups.map(group =>
        ({ controls: Object.entries(group)
            .filter(([, value]) => value !== undefined && value !== '')
            .map(([param, value]) => ({ param, value }))
        }));

const rows = (spells: unknown[]): Row[] =>
    spells
        .map(spell => parseSpellRef(typeof spell === 'string' ? spell : String((spell as { entry?: unknown } | null)?.entry ?? '')))
        .filter((ref): ref is SpellRef => ref !== undefined)
        .map(spellRow);

// Intent: "restLong" -> "Rest long"
function titled(kind: string): string
{
    const words = kind.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}
