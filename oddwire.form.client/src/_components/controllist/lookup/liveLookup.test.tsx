import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { InstanceEntity } from '../../../_context/InstanceEntity';
import { flattenInstance } from '../../../export/flattenInstance';
import { ControlList } from '../ControlList';
import type { ControlDef } from '../controls/controlTypes';
import { ModelRenderContext } from '../models/ModelRenderContext';
import type { ModelMap } from '../models/resolveModel';
import { DbContext } from './DbContext';
import spellModel from '../../../mods/5etools/forms/spell-card/models/spell.global.json';
import statblock from '../../../mods/5etools/forms/monster-card/models/statblock.global.json';

const row = (name: string, range: string) => ({ spell: `${name} (PHB)`, name, range, description: { value: `${name} text`, rows: 2 } });
const db = { Spell: { tableName: 'Spell', primaryKey: 'spell', schema: [], rows: [row('Web', '60 feet'), row('Light', 'Touch')] } };
const models = { 'dnd5e.spell': spellModel, 'dnd5e.statblock': statblock } as unknown as ModelMap;
const controls: ControlDef[] = [{ type: 'model', param: 'cast', src: 'dnd5e.spell' }];
const stored = [{ param: 'spell', value: 'Web (PHB)' }, { param: 'name', value: 'Web' }, { param: 'usage', value: 'Level 2' }];
const start = () => new InstanceEntity({ controls: [{ param: 'cast', value: { controls: stored } }] });

function open(root: InstanceEntity)
{
    const surface = () => (
        <ModelRenderContext.Provider value={{ models, path: [] }}>
            <DbContext.Provider value={db}>
                <ControlList controls={controls} instance={root} onChange={(value, param, subkey = 'value') =>
                {
                    root.setValue(param, subkey, value);
                    view.rerender(surface());
                }} />
            </DbContext.Provider>
        </ModelRenderContext.Provider>
    );
    const view = render(surface());
    fireEvent.click(screen.getByRole('button', { name: 'Web (Level 2)' }));
}

const cast = (root: InstanceEntity) => (root.get('cast')?.value as { controls: { param: string; value: unknown }[] }).controls;

it('shows the selected row without storing it, and stores only edits', () =>
{
    const root = start();
    open(root);

    expect(screen.getByDisplayValue('60 feet')).toBeVisible();
    expect(screen.getByDisplayValue('Web text')).toBeVisible();
    expect(cast(root)).toEqual(stored);

    fireEvent.change(screen.getByDisplayValue('60 feet'), { target: { value: '90 feet' } });
    expect(cast(root)).toEqual([...stored, { param: 'range', value: '90 feet' }]);
});

it('drops edits when another row is picked but keeps params the table does not own', () =>
{
    const root = start();
    open(root);
    fireEvent.change(screen.getByDisplayValue('60 feet'), { target: { value: '90 feet' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Light' } });
    fireEvent.click(screen.getByRole('option', { name: 'Light (PHB)' }));

    expect(screen.getByDisplayValue('Touch')).toBeVisible();
    expect(cast(root).map(control => [control.param, control.value])).toEqual([['spell', 'Light (PHB)'], ['usage', 'Level 2']]);
});

it('exports the live values, and PDF export accepts the model', () =>
{
    const form = { formId: 'form', controls };
    expect(flattenInstance(form, start(), models, false, db).values.cast).toMatchObject({ name: 'Web', range: '60 feet', description: 'Web text', usage: 'Level 2' });
    expect(() => flattenInstance(form, start(), models, true, db)).not.toThrow();
});

it('exports a statblock\'s spell groups with their live spells', () =>
{
    const form: { formId: string; controls: ControlDef[] } = { formId: 'form', controls: [{ type: 'model', param: 'statblock', src: 'dnd5e.statblock' }] };
    const group = { controls: [{ param: 'label', value: 'Level 2' }, { param: 'slots', value: '3' }, { param: 'spells', value: [{ controls: [{ param: 'spell', value: { controls: stored } }] }] }] };
    const root = new InstanceEntity({ controls: [{ param: 'statblock', value: { controls: [{ param: 'spellcasting', value: [{ controls: [{ param: 'spellGroups', value: [group] }] }] }] } }] });

    expect(flattenInstance(form, root, models, false, db).values.statblock).toMatchObject(
        { spellcasting: [{ spellGroups: [{ label: 'Level 2', slots: '3', spells: [{ spell: { name: 'Web', range: '60 feet' } }] }] }] });
});
