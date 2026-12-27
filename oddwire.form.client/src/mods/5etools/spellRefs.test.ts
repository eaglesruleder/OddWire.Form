import { expect, it } from 'vitest';
import { mapMonster } from './monsterMapper';
import { parseSpellRef, spellTitle, usageDaily } from './spellRefs';

it('turns tagged and plain spell mentions into Spell table references', () =>
{
    expect(parseSpellRef('{@spell cure wounds}', 'Level 1')).toEqual({ name: 'Cure Wounds', source: 'PHB', usage: 'Level 1' });
    expect(parseSpellRef('{@spell shadow blade|xge}', 'Level 2')).toMatchObject({ name: 'Shadow Blade', source: 'XGE' });
    expect(parseSpellRef('{@spell levitate} (self only)', '1/day each')).toMatchObject({ name: 'Levitate', usage: '1/day each, self only' });
    expect(parseSpellRef('conjure animals (2 giant spider)', 'Level 3')).toMatchObject({ name: 'Conjure Animals', usage: 'Level 3, 2 giant spider' });
    expect(parseSpellRef('', 'Level 1')).toBeUndefined();
    expect(spellTitle('detect poison and disease')).toBe('Detect Poison and Disease');
    expect(spellTitle('enlarge/reduce')).toBe('Enlarge/Reduce');
    expect([usageDaily('1e'), usageDaily('3')]).toEqual(['1/day each', '3/day']);
});

it('gives an imported caster one spell row per spell beside the text lists', () =>
{
    const row = mapMonster({ name: 'Priest', source: 'MM', spellcasting: [
        { name: 'Spellcasting', will: ['{@spell light}'], daily: { '1e': ['{@spell web}'] }, spells: { 1: { slots: 4, spells: ['{@spell bless}'] } } },
    ] } as unknown as Parameters<typeof mapMonster>[0]);
    const [entry] = (row.spellcasting as { value: { controls: { param: string; value: unknown }[] }[] }).value;
    const list = entry.controls.find(control => control.param === 'spellList')?.value;

    expect(entry.controls.find(control => control.param === 'spells')?.value).toBe('Level 1 (4 slots): bless');
    expect(JSON.stringify(list).match(/\w+ \(PHB\)/g)).toEqual(['Light (PHB)', 'Web (PHB)', 'Bless (PHB)']);
});
