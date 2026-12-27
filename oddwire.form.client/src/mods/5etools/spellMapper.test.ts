import { describe, expect, it } from 'vitest';

import { flattenInstance } from '../../export/flattenInstance';
import { InstanceEntity } from '../../_context';
import type { FormDefinition } from '../../_context';
import form from './forms/spell-card/form.json';
import { mapSpell, SPELL_SCHEMA } from './spellMapper';
import type { RawSpell } from './spellMapper';
import { deTag, entriesToText } from './spellText';

const base: RawSpell =
    {name: 'Test Bolt'
    ,source: 'XPHB'
    ,page: 12
    ,level: 3
    ,school: 'V'
    ,time: [{ number: 1, unit: 'action' }]
    ,range: { type: 'point', distance: { type: 'feet', amount: 150 } }
    ,components: { v: true, s: true, m: { text: 'a pearl worth 100+ GP' } }
    ,duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }]
    ,entries: ['Take {@damage 8d6} Fire damage in a {@variantrule Sphere [Area of Effect]|XPHB|Sphere}.']
    ,entriesHigherLevel: [{ type: 'entries', name: 'Using a Higher-Level Spell Slot', entries: ['Add {@scaledamage 8d6|3-9|1d6}.'] }]
    ,damageInflict: ['fire']
    ,savingThrow: ['dexterity']
    };

describe('mapSpell', () =>
{
    it('flattens a spell into card columns', () =>
    {
        expect(mapSpell(base)).toMatchObject(
            {spell: 'Test Bolt (XPHB)'
            ,level: 'Level 3'
            ,school: 'Evocation'
            ,castingTime: '1 action'
            ,range: '150 feet'
            ,components: 'V, S, M'
            ,material: { hidden: false, value: 'a pearl worth 100+ GP', rows: 1 }
            ,duration: 'Up to 10 minutes'
            ,concentration: true
            ,attackSave: 'DEX save'
            ,effect: '8d6 fire'
            ,description: { value: 'Take 8d6 Fire damage in a Sphere.' }
            ,higherLevel: { hidden: false, value: 'Add 1d6.' }
            ,source: 'XPHB p12'
            });
    });

    it('drops the boilerplate lead-in from a reaction trigger', () =>
        expect(mapSpell({ ...base, time: [{ number: 1, unit: 'reaction', condition: 'which you take when hit by an attack' }] }))
            .toMatchObject({ castingTime: '1 reaction', trigger: { value: 'when hit by an attack' } }));

    it('keeps 2014 and 2024 printings as separate rows', () =>
        expect(mapSpell(base).spell).not.toBe(mapSpell({ ...base, source: 'PHB' }).spell));

    it.each<[RawSpell['range'], string]>(
        [[{ type: 'cone', distance: { type: 'feet', amount: 60 } }, 'Self (60-foot cone)']
        ,[{ type: 'sphere', distance: { type: 'miles', amount: 5 } }, 'Self (5-mile-radius sphere)']
        ,[{ type: 'point', distance: { type: 'touch' } }, 'Touch']
        ,[{ type: 'point', distance: { type: 'miles', amount: 1 } }, '1 mile']
        ,[{ type: 'special' }, 'Special']
        ])('formats range %j', (range, expected) =>
        expect(mapSpell({ ...base, range }).range).toBe(expected));

    it('only emits columns the form and table schema both know', () =>
    {
        const formParams = (form.controls as { type: string; param: string; controls?: { param: string }[] }[])
            .flatMap(control => control.type === 'layoutColumn' ? control.controls ?? [] : [control])
            .map(control => control.param);
        const schemaParams = SPELL_SCHEMA.map(column => column.param);

        for (const column of Object.keys(mapSpell(base, { collection: 'Book' })))
        {
            expect(formParams).toContain(column);
            expect(schemaParams).toContain(column);
        }
    });

    it('clears optional text from the export when a refill lacks it', () =>
    {
        const instance = InstanceEntity.from({ formId: form.formId, controls: [] });
        const fill = (spell: RawSpell) =>
            Object.entries(mapSpell(spell)).forEach(([param, value]) =>
                typeof value === 'object'
                ?   instance.setControls({ [param]: value as Record<string, unknown> })
                :   instance.setValues({ [param]: value }));

        fill(base);
        fill({ ...base, components: { v: true }, entriesHigherLevel: undefined });

        const { values } = flattenInstance(form as unknown as FormDefinition, instance);
        expect(values.cardNotes).toBe('');
        expect(values.durationCard).toBe('Concentration, Up to 10 minutes');
    });
});

describe('spell text', () =>
{
    it.each(
        [['{@chance 5|||Message lost!|Message arrives}', '5 percent']
        ,['{@quickref Cover||3||total cover}', 'total cover']
        ,['{@dc 15}, {@hit +6}, {@dice 1d20 - 3|4}', 'DC 15, +6, 4']
        ,['{@b see {@spell Heal|XPHB}}', 'see Heal']
        ,['\u22125', '-5']
        ])('renders %s', (input, expected) =>
        expect(deTag(input)).toBe(expected));

    it('renders lists and roll tables', () =>
        expect(entriesToText(
            [{ type: 'list', items: ['One', { type: 'item', name: 'Two:', entries: ['b'] }] }
            ,{ type: 'table', colLabels: ['d8', 'Ray'], rows: [[{ type: 'cell', roll: { min: 1, max: 2 } }, 'Red'], ['8', 'Blue']] }
            ])).toBe('• One\n• Two: b\n\nd8 | Ray\n1-2 | Red\n8 | Blue'));
});
