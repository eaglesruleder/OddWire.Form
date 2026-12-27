import { expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { __resetLocalforage } from '../../../__mocks__/localforage';
import { formStore } from '../../_context/FormContext';
import { instanceStore } from '../../_context/InstanceContext';
import type { FormDefinition, FormInstance } from '../../_context/types';
import { upgradeSpellcasting } from './upgradeSpellcasting';

vi.mock('localforage');

const spell = (name: string, usage: string, ...edits: { param: string; value: unknown }[]) =>
    ({ controls: [{ param: 'spell', value: { controls: [{ param: 'spell', value: `${name} (PHB)` }, { param: 'name', value: name }, { param: 'usage', value: usage }, ...edits] } }] });

const sheet = (...controls: { param: string; value: unknown }[]): FormInstance =>
    ({ controls: [{ param: 'npcs', value: [{ controls: [{ param: 'statblock', value: { controls: [{ param: 'spellcasting', value: [{ controls: [{ param: 'name', value: 'Magic' }, ...controls] }] }] } }] }] }] });

function groupsOf(instance: FormInstance)
{
    const entry = JSON.parse(JSON.stringify(instance)).controls[0].value[0].controls[0].value.controls[0].value[0];
    const read = (row: FormInstance) => Object.fromEntries(row.controls.map(control => [control.param, control.value]));
    const { spellGroups, ...rest } = read(entry);
    return { rest, groups: (spellGroups as FormInstance[] ?? []).map(read).map(group =>
        [group.label, group.slots, (group.spells as FormInstance[]).map(row => read(read(row).spell as FormInstance)).map(({ name, usage, range }) => [name, usage, range].filter(Boolean).join(' | '))]) };
}

it('regroups nested spell lists, keeping edits, notes and text-only additions', () =>
{
    const old = sheet(
        { param: 'will', value: 'dancing lights' },
        { param: 'daily', value: '1e: levitate (self only)\nPer moon: bless' },
        { param: 'spells', value: 'Cantrips: light\nLevel 1 (4 slots): cure wounds, conjure animals (2 wolves, tame)' },
        { param: 'spellList', value: [spell('Dancing Lights', 'At will'), spell('Levitate', '1/day each, self only'), spell('Light', 'Cantrip')
            ,spell('Cure Wounds', 'Level 1', { param: 'range', value: '30 feet' }), spell('Web', 'Level 2'), { controls: [] }] },
    );

    const next = upgradeSpellcasting(old);
    expect(groupsOf(next)).toEqual({ rest: { name: 'Magic' }, groups:
        [['At will', undefined, ['Dancing Lights']]
        ,['1/day each', undefined, ['Levitate | self only']]
        ,['Per moon', undefined, ['Bless']]
        ,['Cantrips', undefined, ['Light']]
        ,['Level 1', '4', ['Cure Wounds | 30 feet', 'Conjure Animals | 2 wolves, tame']]
        ,['Level 2', undefined, ['Web']]
        ] });
    expect(upgradeSpellcasting(next)).toBe(next);
});

it('upgrades text-only statblocks and leaves everything else untouched', () =>
{
    expect(groupsOf(upgradeSpellcasting(sheet({ param: 'spells', value: 'Level 1 (2 slots): bless' }))).groups).toEqual([['Level 1', '2', ['Bless']]]);
    const plain = sheet({ param: 'ability', value: 'wis' });
    expect(upgradeSpellcasting(plain)).toBe(plain);
});

it('waits for a template that shows spell groups, then upgrades once and keeps a backup', async () =>
{
    __resetLocalforage();
    const body = { ...sheet({ param: 'will', value: 'light' }), formId: 'sheet', instanceId: 'saved' };
    await localforage.createInstance({ name: 'oddwire.form', storeName: 'instances' }).setItem('saved', body);
    const form = (param: string): FormDefinition => ({ formId: 'sheet', controls: [{ type: 'looper', param: 'npcs', controls: [{ type: 'looper', param, controls: [] }] }] });

    await formStore.saveForm(form('spellList'));
    expect(await instanceStore.getInstance('saved')).toEqual(body);

    await formStore.saveForm(form('spellGroups'));
    expect(await instanceStore.getInstance('saved')).toEqual(upgradeSpellcasting(body));
    const backups = localforage.createInstance({ name: 'oddwire.form', storeName: 'modelMigrationBackups' });
    expect(await backups.getItem(JSON.stringify(['sheet', 'spellGroups', 'saved']))).toEqual(body);
});
