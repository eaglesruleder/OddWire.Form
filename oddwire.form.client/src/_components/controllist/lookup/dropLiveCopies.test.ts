import { expect, it } from 'vitest';
import type { ControlDef } from '../controls/controlTypes';
import type { ModelMap } from '../models/resolveModel';
import statblock from '../../../mods/5etools/forms/monster-card/models/statblock.global.json';
import { dropLiveCopies } from './dropLiveCopies';

const models = { 'dnd5e.statblock': statblock } as unknown as ModelMap;
const controls: ControlDef[] = [{ type: 'collapsible', param: 'roster', controls: [
    { type: 'looper', param: 'npcs', controls: [{ type: 'model', param: 'statblock', src: 'dnd5e.statblock' }] },
] }];
const row = { monster: 'Asha', name: 'Asha', ac: '16', hp: '27', trait: { hidden: true }, action: { hidden: false, value: [{ controls: [{ param: 'name', value: 'Mace' }] }] } };
const db = { Monster: { tableName: 'Monster', primaryKey: 'monster', schema: [], rows: [row] } };
const sheet = (monster: string, ...copied: { param: string; [key: string]: unknown }[]) => ({ controls: [{ param: 'npcs', value: [
    { instanceId: 'r', controls: [{ param: 'statblock', value: { controls: [{ param: 'monster', value: monster }, ...copied] } }] },
] }] });

it('keeps only the key and real edits of a copied statblock', () =>
{
    const action = { param: 'action', hidden: false, value: [{ controls: [{ value: 'Mace', param: 'name' }] }] };
    const saved = sheet('Asha', { param: 'name', value: 'Asha' }, { param: 'ac', value: '18' }, { param: 'hp', value: '' }, { param: 'trait', hidden: true }, action, { param: 'notes', value: 'Fled' });
    const slim = dropLiveCopies(saved, controls, models, db);

    expect(slim).toEqual(sheet('Asha', { param: 'ac', value: '18' }, { param: 'hp', value: '' }, { param: 'notes', value: 'Fled' }));
    expect(dropLiveCopies(slim, controls, models, db)).toBe(slim);
});

it('leaves a statblock whole when its monster is not in the table', () =>
{
    const saved = sheet('Homebrew', { param: 'name', value: 'Homebrew' }, { param: 'ac', value: '16' });
    expect(dropLiveCopies(saved, controls, models, db)).toBe(saved);
    expect(dropLiveCopies(saved, controls, models, {})).toBe(saved);
});
