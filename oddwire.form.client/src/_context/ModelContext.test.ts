import localforage from 'localforage';
import { beforeEach, expect, it, vi } from 'vitest';
import { __resetLocalforage } from '../../__mocks__/localforage';
import { ModelStore } from './ModelContext';
import { PackageResourceStore, emptyResources } from './PackageResourceStore';

vi.mock('localforage');
beforeEach(__resetLocalforage);

const model = (modelId: string, label: string) => ({ modelId, label, controls: [] });

it('backs up old registrations, keeps edited published definitions, and recovers detached publishers as app entries', async () =>
{
    const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'models' });
    const old = {
        _global: {
            shared: { definition: model('shared', 'Edited installed definition'), publisher: 'publisher' },
            detached: { definition: model('detached', 'Detached'), publisher: 'removed-form' },
            app: { definition: model('app', 'App model') },
        },
        publisher: { local: { definition: model('local', 'Legacy local') } },
    };
    await storage.setItem('registry', old);
    const resources = new PackageResourceStore();
    const registry = new ModelStore(resources);
    await registry.migrateLegacy(new Set(['publisher']));
    expect(resources.read().publisher.published.models).toEqual([old._global.shared.definition]);
    expect(registry.get('publisher').local.label).toBe('Legacy local');
    expect(registry.list('_global')).toEqual([
        { definition: old._global.detached.definition, detachedPublisher: 'removed-form' }, old._global.app,
    ]);
    expect(await storage.getItem('legacy-publication-backup')).toEqual(old);

    const reopenedResources = new PackageResourceStore();
    const reopened = new ModelStore(reopenedResources);
    await reopened.migrateLegacy(new Set(['publisher']));
    expect(reopenedResources.read()).toEqual(resources.read());
    expect(reopened.get('other').shared.label).toBe('Edited installed definition');
    expect(reopened.get('other').detached.label).toBe('Detached');
});

it('keeps app edits separate from a higher published definition', async () =>
{
    const resources = new PackageResourceStore();
    const registry = new ModelStore(resources);
    await resources.run(() => resources.write({
        publisher: { local: emptyResources, published: { tables: [], models: [model('shared', 'Package')] } },
    }));
    await registry.saveGlobal(model('shared', 'App'));
    expect(registry.list('_global')).toEqual([{ definition: model('shared', 'App') }]);
    expect(registry.get().shared.label).toBe('Package');
    await resources.run(() => resources.write({}));
    expect(registry.get().shared.label).toBe('App');
});
