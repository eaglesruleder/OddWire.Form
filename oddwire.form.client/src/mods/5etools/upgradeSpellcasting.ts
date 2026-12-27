import type { ControlInstance, FormInstance } from '../../_context/types';
import { frequencyLabel, levelLabel, listLabel, spellGroupRows } from './spellGroups';
import type { SpellGroup } from './spellGroups';
import { parseSpellRef, spellRow } from './spellRefs';

// Intent: the control an up-to-date statblock template declares; sheets are only upgraded once their template can show it
export const SPELL_GROUPS = 'spellGroups';
const LEGACY = new Set(['will', 'daily', 'spells', 'spellList', 'spellListTitle']);

type ListedSpell = { row: FormInstance; name: string; label: string };

// Intent: statblocks saved before spell groups kept text lists plus one flat spellList. Regroup them wherever a spellcasting looper
// is nested, keeping each listed spell's own edits and adding any spell that only the text mentions. Unchanged input returns as is.
export function upgradeSpellcasting(instance: FormInstance): FormInstance
{
    let changed = false;
    const controls = instance.controls.map(control =>
    {
        const value = upgradeValue(control.value, control.param === 'spellcasting');
        if (value === control.value)
            return control;
        changed = true;
        return { ...control, value };
    });
    return changed ? { ...instance, controls } : instance;
}

function upgradeValue(value: unknown, spellcasting: boolean): unknown
{
    if (isInstance(value))
        return upgradeSpellcasting(value);
    if (!Array.isArray(value))
        return value;

    const next = value.map((row: unknown) => !isInstance(row) ? row : spellcasting ? upgradeRow(row) : upgradeSpellcasting(row));
    return next.some((row, index) => row !== value[index]) ? next : value;
}

function upgradeRow(row: FormInstance): FormInstance
{
    if (!row.controls.some(control => LEGACY.has(control.param)) || row.controls.some(control => control.param === SPELL_GROUPS))
        return row;

    const read = (param: string): unknown => row.controls.findLast(control => control.param === param)?.value;
    const groups = regroup(textGroups(read), listedSpells(read('spellList')));
    const kept: ControlInstance[] = row.controls.filter(control => !LEGACY.has(control.param));
    return { ...row, controls: groups.length > 0 ? [...kept, { param: SPELL_GROUPS, value: spellGroupRows(groups) }] : kept };
}

function textGroups(read: (param: string) => unknown): SpellGroup[]
{
    const lines = (param: string): string[] => String(read(param) ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const spells = (text: string): SpellGroup['spells'] =>
        text.split(/,(?![^(]*\))/).map(spell => parseSpellRef(spell.trim())).filter(ref => ref !== undefined).map(spellRow);

    const daily = lines('daily').map((line): SpellGroup =>
    {
        const [, frequency, list] = line.match(/^(\d+e?)\s*:(.*)$/) ?? [];
        return frequency
        ?   { label: frequencyLabel('daily', frequency), kind: 'daily', spells: spells(list) }
        :   customLine(line, spells);
    });
    const slots = lines('spells').map((line): SpellGroup =>
    {
        const [, level, count, list] = line.match(/^(?:Cantrips|Level (\d+))\s*(?:\((\d+) slots?\))?\s*:(.*)$/i) ?? [];
        return list !== undefined
        ?   { label: levelLabel(level ?? '0'), kind: 'slots', level: level ?? '0', slots: count, spells: spells(list) }
        :   customLine(line, spells);
    });
    const will = lines('will').join(', ');
    return [...(will ? [{ label: listLabel('will'), kind: 'will', spells: spells(will) }] : []), ...daily, ...slots];
}

// Intent: a line the user wrote in their own words keeps its own title ("Per moon: bless"), or stays whole when it has none
function customLine(line: string, spells: (text: string) => SpellGroup['spells']): SpellGroup
{
    const [, label, list] = line.match(/^([^:]+):(.*)$/) ?? [];
    return label ? { label: label.trim(), kind: 'custom', spells: spells(list) } : { label: line, kind: 'custom', spells: [] };
}

function listedSpells(value: unknown): ListedSpell[]
{
    if (!Array.isArray(value))
        return [];

    return value.filter(isInstance).flatMap((row): ListedSpell[] =>
    {
        const model = row.controls.findLast(control => control.param === 'spell');
        if (!model || !isInstance(model.value) || model.value.controls.length === 0)
            return [];

        const read = (param: string): string => String((model.value as FormInstance).controls.findLast(control => control.param === param)?.value ?? '');
        const [, base, note] = read('usage').match(/^([^,]*)(?:,\s*(.*))?$/s) ?? [];
        const controls = model.value.controls.filter(control => control.param !== 'usage');
        const next = { ...model, value: { ...model.value, controls: note ? [...controls, { param: 'usage', value: note }] : controls } };
        return [
            {row: { ...row, controls: row.controls.map(control => control === model ? next : control) }
            ,name: (read('name') || read('spell').replace(/ \([^)]*\)$/, '')).toLowerCase()
            ,label: base?.trim() === 'Cantrip' ? levelLabel('0') : base?.trim() || 'Spells'
            }];
    });
}

// Intent: the list wins over the text for a spell in both, since its popup may hold edits
function regroup(groups: SpellGroup[], listed: ListedSpell[]): SpellGroup[]
{
    const waiting = new Set(listed);
    const names = new Set(listed.map(spell => spell.name));
    const next = groups.map(group => ({ ...group, spells: group.spells.flatMap(row =>
    {
        const name = spellName(row);
        const match = [...waiting].find(spell => spell.name === name && spell.label === group.label);
        if (match)
            waiting.delete(match);
        return match ? [match.row as SpellGroup['spells'][number]] : names.has(name) ? [] : [row];
    }) }));

    for (const spell of waiting)
    {
        let group = next.find(entry => entry.label === spell.label);
        if (!group)
            next.push(group = { label: spell.label, kind: 'custom', spells: [], ...levelOf(spell.label) });
        group.spells.push(spell.row as SpellGroup['spells'][number]);
    }
    return next;
}

function levelOf(label: string): Partial<SpellGroup>
{
    const level = label === levelLabel('0') ? '0' : label.match(/^Level (\d+)$/)?.[1];
    return level ? { kind: 'slots', level } : label === listLabel('will') ? { kind: 'will' } : /^\d+\/day/.test(label) ? { kind: 'daily' } : {};
}

function spellName(row: FormInstance): string
{
    const model = row.controls[0].value as FormInstance;
    return String(model.controls.find(control => control.param === 'name')?.value ?? '').toLowerCase();
}

function isInstance(value: unknown): value is FormInstance
{
    return typeof value === 'object' && value !== null && Array.isArray((value as FormInstance).controls);
}
