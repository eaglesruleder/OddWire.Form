import { beforeEach, expect, it, vi } from 'vitest';
import { __resetLocalforage } from '../../__mocks__/localforage';
import { ModelStore } from './ModelContext';

vi.mock('localforage');

beforeEach(__resetLocalforage);

const model = (label: string, global = false) => ({ modelId: 'shared', label, global, controls: [] });
const installed = async () => undefined;

it('persists local overrides, reconciles local removal, and retains published models on form deletion', async () =>
{
    const registry = new ModelStore();
    await registry.install('publisher', [model('Published', true), model('Publisher local')], installed);
    await registry.install('consumer', [model('Consumer local')], installed);

    const reopened = new ModelStore();
    await reopened.initialise();
    expect(reopened.get('publisher').shared.label).toBe('Publisher local');
    expect(reopened.get('consumer').shared.label).toBe('Consumer local');
    expect(reopened.get('other').shared.label).toBe('Published');
    await reopened.install('consumer', [], installed);
    expect(reopened.get('consumer').shared.label).toBe('Published');
    await reopened.deleteLocal('publisher');
    expect(reopened.get('publisher').shared.label).toBe('Published');

    await reopened.saveGlobal(model('Edited'));
    expect(reopened.list('_global')[0].publisher).toBe('publisher');
    await reopened.delete('_global', 'shared');
    expect(reopened.get('publisher').shared).toBeUndefined();
});

it('rejects collisions before work and restores persisted registrations if installation fails', async () =>
{
    const registry = new ModelStore();
    await registry.install('publisher', [model('Original', true)], installed);
    const noWrites = vi.fn(installed);
    await expect(registry.install('other', [model('Collision', true)], noWrites)).rejects.toThrow('different owner');
    expect(noWrites).not.toHaveBeenCalled();
    await expect(registry.install('publisher', [model('Retry', true), model('Local')], async () =>
    {
        expect(registry.get('publisher').shared.label).toBe('Local');
        throw new Error('write failure');
    })).rejects.toThrow('write failure');

    const reopened = new ModelStore();
    await reopened.initialise();
    expect(reopened.get('publisher').shared.label).toBe('Original');
    await reopened.saveGlobal({ modelId: 'app', controls: [] });
    expect(reopened.get('other').app).toBeDefined();
});
