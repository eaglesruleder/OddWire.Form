import { expect, it } from 'vitest';
import { mapMonster } from './monsterMapper';
import type { RawMonster } from './monsterMapper';
import { parseSpellRef, spellTitle } from './spellRefs';

type Row = { controls: { param: string; value: unknown }[] };
const values = (row: Row): Record<string, unknown> => Object.fromEntries(row.controls.map(control => [control.param, control.value]));
const mapEntry = (entry: object): Record<string, unknown> =>
    values((mapMonster({ name: 'Caster', spellcasting: [entry] } as unknown as RawMonster).spellcasting as { value: Row[] }).value[0]);

it('turns tagged and plain spell mentions into Spell table references', () =>
{
    expect(parseSpellRef('{@spell cure wounds}')).toEqual({ name: 'Cure Wounds', source: 'PHB' });
    expect(parseSpellRef('{@spell shadow blade|xge}')).toMatchObject({ name: 'Shadow Blade', source: 'XGE' });
    expect(parseSpellRef('{@spell levitate} (self only)')).toMatchObject({ name: 'Levitate', note: 'self only' });
    expect(parseSpellRef('{@spell conjure animals} (2 {@creature giant spider|mm|giant spiders})')).toMatchObject({ note: '2 giant spiders' });
    expect(parseSpellRef('{@spell mage armor}*')).toMatchObject({ name: 'Mage Armor', note: '*' });
    expect(parseSpellRef('conjure animals (2 giant spider)')).toMatchObject({ name: 'Conjure Animals', note: '2 giant spider' });
    expect(parseSpellRef('')).toBeUndefined();
    expect(spellTitle('detect poison and disease')).toBe('Detect Poison and Disease');
    expect(spellTitle('enlarge/reduce')).toBe('Enlarge/Reduce');
});

it('imports each 5etools frequency and slot level as its own titled group', () =>
{
    const spells = ['{@spell web}'];
    const entry = mapEntry(
        {name: 'Spellcasting'
        ,headerEntries: ['Casts:']
        ,footerEntries: ['*Cast before combat.']
        ,will: ['{@spell light}', { entry: '{@spell fly}', hidden: true }]
        ,daily: { '1e': spells, '3': spells }
        ,recharge: { 5: spells, 6: spells }
        ,restLong: { 1: spells }
        ,charges: { '2e': spells }
        ,legendary: { 1: spells }
        ,moonPhase: { 1: spells }
        ,hidden: ['will']
        ,spells: { 0: { spells }, 1: { slots: 4, spells }, 5: { slots: 2, lower: 1, spells } }
        });

    const groups = (entry.spellGroups as Row[]).map(values);
    expect(groups.map(group => [group.label, group.slots])).toEqual(
        [['At will', undefined], ['3/day', undefined], ['1/day each', undefined], ['Recharge 6', undefined], ['Recharge 5–6', undefined]
        ,['1/long rest', undefined], ['2 charges each', undefined], ['Legendary action', undefined], ['Moon phase 1', undefined]
        ,['Cantrips', undefined], ['Level 1', '4'], ['Level 1–5', '2']]);
    expect(JSON.stringify(groups[0].spells).match(/\w+ \(PHB\)/g)).toEqual(['Light (PHB)', 'Fly (PHB)']);
    expect(groups[10]).toMatchObject({ kind: 'slots', level: '1' });
    expect(entry.footerEntries).toBe('*Cast before combat.');
});

it('names a creature type that offers a choice', () =>
{
    expect(mapMonster({ name: 'Empyrean', type: { type: { choose: ['celestial', 'fiend'] }, tags: ['titan'] } }).type).toBe('Celestial or fiend (titan)');
});
