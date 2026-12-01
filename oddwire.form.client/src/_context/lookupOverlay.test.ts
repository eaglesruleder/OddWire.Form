import { expect, it } from 'vitest';
import type { LookupTable } from './types';
import { resolveLookupOverlay } from './lookupOverlay';
import { InstanceEntity } from './InstanceEntity';
import { fillLookupSelection } from '../_components/controllist/lookup/fillLookupSelection';
import { resolveDbOptions } from '../_components/controllist/lookup/resolveDbOptions';

const table = (rows: LookupTable['rows'], properties: Partial<LookupTable> = {}): LookupTable =>
    ({ tableName: 'Example', schema: [], rows, ...properties });

it('joins exact keys in global order and preserves sparse, falsy, and structured overrides', () =>
{
    const base = table([
        { key: 0, hp: 25, image: 'global', inherit: 'keep', patch: { hidden: false, value: 'original' }, traits: ['base'] },
        { key: 'Case', image: 'global only' },
    ], { primaryKey: 'key', schema: [{ type: 'text', param: 'hp' }, { type: 'text', param: 'key' }] });
    const local = table([
        { key: '0', image: '', inherit: undefined, hp: 0, patch: { hidden: true }, traits: [], ready: false, notes: null },
        { key: 'case', image: 'local only' },
    ], { mergeMode: 'overlay', schema: [{ type: 'text', param: 'hp', label: 'Health' }, { type: 'text', param: 'image' }] });
    const effective = resolveLookupOverlay(base, local);
    expect(effective.rows).toEqual([
        { key: 0, hp: 0, image: '', inherit: 'keep', patch: { hidden: true }, traits: [], ready: false, notes: null },
        base.rows[1],
        local.rows[1],
    ]);
    expect(effective.schema.map(column => [column.param, column.label])).toEqual([['hp', 'Health'], ['key', undefined], ['image', undefined]]);
    const instance = new InstanceEntity({ controls: [] });
    expect(resolveDbOptions('Example', { Example: effective }, instance, []).controls.map(option => option.value)).toEqual(['0', 'Case', 'case']);
    fillLookupSelection({ table: 'Example', valueParam: 'key', fill: true }, { Example: effective }, instance, '0');
    (instance.get('traits')!.value as string[]).push('instance edit');
    expect(local.rows[0].traits).toEqual([]);
    expect(base.rows[0].patch).toEqual({ hidden: false, value: 'original' });
});

it('validates both key sets, key declarations, and the standalone schema', () =>
{
    const local = table([{ key: 'one' }], { primaryKey: 'key', mergeMode: 'overlay' });
    expect(resolveLookupOverlay(undefined, local).schema).toEqual([{ type: 'text', param: 'key', label: 'key' }]);
    expect(() => resolveLookupOverlay(undefined, { ...local, primaryKey: undefined })).toThrow('Declare a primaryKey');
    expect(() => resolveLookupOverlay(table([], { primaryKey: 'different' }), local)).toThrow('conflicts');
    for (const key of [undefined, null, '', '  ', false, Number.POSITIVE_INFINITY, {}])
        expect(() => resolveLookupOverlay(undefined, { ...local, rows: [{ key }] })).toThrow('Invalid "key"');
    const duplicates = [{ key: 1 }, { key: '1' }];
    expect(() => resolveLookupOverlay(table(duplicates), local)).toThrow('Duplicate "key"');
    expect(() => resolveLookupOverlay(undefined, { ...local, rows: duplicates })).toThrow('Duplicate "key"');
});
