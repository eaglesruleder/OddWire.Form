import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('localforage');
import { lookupStore } from './LookupContext';
import { __resetLocalforage } from '../../__mocks__/localforage';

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
