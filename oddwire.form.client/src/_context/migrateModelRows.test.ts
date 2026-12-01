import { expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { __resetLocalforage } from '../../__mocks__/localforage';
import { formStore } from './FormContext';
import { instanceStore } from './InstanceContext';
import { migrateModelRows } from './migrateModelRows';
import type { FormInstance } from './types';

vi.mock('localforage');

const migration = { version: '2', rules: [{ looper: 'rows', model: 'details', params: ['name', 'hp'] }] };

it('preserves nested edits, explicit clears, row metadata and unrelated values on repeated migration', () =>
{
    const body = { controls: [{ param: 'rows', value: [
        { instanceId: 'row', controls: [
            { param: 'name', value: 'Old', hidden: true },
            { param: 'hp', value: null },
            { param: 'other', value: 'keep' },
            { param: 'details', value: { instanceId: 'nested', controls: [{ param: 'name', value: '' }] } },
        ] },
        { controls: [{ param: 'details', value: null }, { param: 'name', value: 'keep legacy' }] },
    ] }] };
    const migrated = migrateModelRows(body, migration);
    expect(migrated.controls[0].value).toEqual([
        { instanceId: 'row', controls: [
            { param: 'other', value: 'keep' },
            { param: 'details', value: { instanceId: 'nested', controls: [
                { param: 'name', value: '', hidden: true }, { param: 'hp', value: null },
            ] } },
        ] },
        body.controls[0].value[1],
    ]);
    expect(migrateModelRows(migrated, migration)).toBe(migrated);
});

it('backs up an existing instance once and applies migration only for the installed target version', async () =>
{
    __resetLocalforage();
    const body: FormInstance = { formId: 'test', instanceId: 'saved', controls: [{ param: 'rows', value: [
        { controls: [{ param: 'name', value: 'Edited before upgrade' }] },
    ] }] };
    const bodies = localforage.createInstance({ name: 'oddwire.form', storeName: 'instances' });
    await bodies.setItem('saved', body);
    await formStore.saveForm({ formId: 'test', version: '1', controls: [], modelRowMigration: migration });
    expect(await instanceStore.getInstance('saved')).toEqual(body);
    await formStore.saveForm({ formId: 'test', version: '2', controls: [], modelRowMigration: migration });
    const migrated = await instanceStore.getInstance('saved');
    expect(migrated).toEqual(migrateModelRows(body, migration));
    expect(await instanceStore.getInstance('saved')).toEqual(migrated);
    const backups = localforage.createInstance({ name: 'oddwire.form', storeName: 'modelMigrationBackups' });
    expect(await backups.getItem(JSON.stringify(['test', '2', 'saved']))).toEqual(body);
});
