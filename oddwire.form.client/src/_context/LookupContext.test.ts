import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('localforage');
import { lookupStore } from './LookupContext';
import { __resetLocalforage } from '../../__mocks__/localforage';
import type { LookupTable } from './types';

const table = (tableName: string, value: string) => ({ tableName, schema: [], rows: [{ value }] });
beforeEach(() => { __resetLocalforage(); lookupStore.db = {}; lookupStore.initialised = false; });

describe('form lookup scopes', () =>
{
    it('overlays whole local tables and persists replacements without touching other scopes', async () =>
    {
        await lookupStore.saveTable('_global', table('T', 'global'));
        await lookupStore.replaceScope('a', [table('T', 'a'), table('Old', 'old')]);
        await lookupStore.replaceScope('b', [table('T', 'b')]);
        await lookupStore.replaceScope('a', [{ tableName: 'T', schema: [], rows: [] }]);
        expect(lookupStore.get('a').T.rows).toEqual([]);
        expect(lookupStore.get('a').Old).toBeUndefined();
        expect(lookupStore.get('b').T.rows).toEqual([{ value: 'b' }]);
        lookupStore.db = {}; lookupStore.initialised = false;
        await lookupStore.initialise();
        expect(lookupStore.get('a').T.rows).toEqual([]);
        await lookupStore.deleteScope('a');
        expect(lookupStore.get('a').T.rows).toEqual([{ value: 'global' }]);
        expect(lookupStore.get('b').T.rows).toEqual([{ value: 'b' }]);
    });

    it('rejects reserved and unsafe scopes and table names', async () =>
    {
        for (const scope of ['_global', '__proto__', 'constructor', ''])
        {
            await expect(lookupStore.replaceScope(scope, [])).rejects.toThrow();
            await expect(lookupStore.deleteScope(scope)).rejects.toThrow();
        }
        await expect(lookupStore.replaceScope('a', [table('__proto__', 'x')])).rejects.toThrow();
    });
});

it('keeps raw overrides separate through reload, base changes, and form refresh', async () =>
{
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try
    {
        await lookupStore.saveTable('_global', { tableName: 'Monster', schema: [], rows: [{ monster: 'Sample', hp: 'old', image: 'global' }] });
        // Intent: reopening migrates a legacy installed Monster table without touching its rows.
        await lookupStore.initialise();
        expect(lookupStore.getTable('_global', 'Monster')?.primaryKey).toBe('monster');
        const overlay: LookupTable = { tableName: 'Monster', primaryKey: 'monster', mergeMode: 'overlay', schema: [], rows: [
            { monster: 'Sample', image: 'local', hp: undefined },
            { monster: 'Only here', hp: 'extra' },
        ] };
        await lookupStore.replaceScope('chapter', [overlay]);
        expect(lookupStore.getTable('chapter', 'Monster')?.rows[0]).toEqual({ monster: 'Sample', image: 'local' });
        expect(lookupStore.get('different').Monster.rows).toEqual([{ monster: 'Sample', hp: 'old', image: 'global' }]);

        await lookupStore.importRows('_global', 'Monster', [{ monster: 'Sample', hp: 'new', image: 'global' }], [{ type: 'text', param: 'hp' }]);
        lookupStore.db = {};
        lookupStore.initialised = false;
        await lookupStore.initialise();
        expect(lookupStore.get('chapter').Monster.rows).toEqual([{ monster: 'Sample', hp: 'new', image: 'local' }, { monster: 'Only here', hp: 'extra' }]);
        await expect(lookupStore.replaceScope('chapter', [{ ...overlay, primaryKey: 'hp', rows: [] }])).rejects.toThrow('conflicts');
        expect(lookupStore.getTable('chapter', 'Monster')?.rows).toHaveLength(2);

        await lookupStore.deleteTable('_global', 'Monster');
        expect(lookupStore.get('chapter').Monster.rows[0]).toEqual({ monster: 'Sample', image: 'local' });
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('no global base'));
        await lookupStore.saveTable('_global', { tableName: 'Monster', schema: [], primaryKey: 'monster', rows: [{ monster: 'Sample', hp: 'restored' }] });
        expect(lookupStore.get('chapter').Monster.rows[0]).toEqual({ monster: 'Sample', image: 'local', hp: 'restored' });
        await lookupStore.replaceScope('chapter', []);
        expect(lookupStore.get('chapter').Monster.rows).toEqual([{ monster: 'Sample', hp: 'restored' }]);
    }
    finally
    {
        warn.mockRestore();
    }
});

it('skips a stale invalid overlay without losing a valid global table', async () =>
{
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try
    {
        const base = { tableName: 'Example', primaryKey: 'id', schema: [], rows: [{ id: 'a', value: 'global' }] };
        await lookupStore.saveTable('_global', base);
        lookupStore.db.chapter = { Example: { ...base, mergeMode: 'overlay', rows: [{ id: 'a' }, { id: 'a' }] } };
        expect(lookupStore.get('chapter').Example.rows).toEqual(base.rows);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Duplicate "id" value'));
    }
    finally
    {
        warn.mockRestore();
    }
});
