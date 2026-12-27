import { createContext } from 'react';
import localforage from 'localforage';
import { validateModel } from '../_components/controllist/models/resolveModel';
import type { ModelDefinition, ModelMap } from '../_components/controllist/models/resolveModel';
import { requireFormScope } from './lookupKeys';
import { GLOBAL_SCOPE } from './types';
import { emptyResources, packageResourceStore } from './PackageResourceStore';
import type { PackageRegistry, PackageResourceStore } from './PackageResourceStore';
import { reportResourceDiagnostic, resolveResourceModels, resourceLayers } from './resourceLayers';

type RegisteredModel = { definition: ModelDefinition; publisher?: string; detachedPublisher?: string };
type ModelRegistry = Record<string, Record<string, RegisteredModel>>;
const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'models' });
const REGISTRY_KEY = 'registry';
const LEGACY_BACKUP = 'legacy-publication-backup';
const LEGACY_MIGRATED = 'legacy-publication-migrated';

export class ModelStore
{
    private registry: ModelRegistry = {};
    private loading?: Promise<void>;
    private pending: Promise<unknown> = Promise.resolve();
    initialised = false;
    readonly resources: PackageResourceStore;

    constructor(resources: PackageResourceStore = packageResourceStore)
    {
        this.resources = resources;
    }

    initialise = async (): Promise<void> =>
    {
        this.loading ??= this.load().catch(error => { this.loading = undefined; throw error; });
        await this.loading;
    };

    private async load(): Promise<void>
    {
        this.registry = await storage.getItem<ModelRegistry>(REGISTRY_KEY) ?? {};
        this.initialised = true;
    }

    get = (formId?: string): ModelMap =>
        resolveResourceModels(resourceLayers(
            { tables: [], models: this.raw(GLOBAL_SCOPE) }, this.resources.read(), formId,
            formId ? { tables: [], models: this.raw(formId) } : undefined,
        ), reportResourceDiagnostic);

    raw = (scope: string): ModelDefinition[] => this.list(scope).map(entry => entry.definition);
    list = (scope: string): RegisteredModel[] => Object.values(this.scope(scope));

    saveGlobal = (model: ModelDefinition): Promise<void> => this.enqueue(async () =>
    {
        validateModel(model);
        const global = this.scope(GLOBAL_SCOPE);
        await this.persist({ ...this.registry, [GLOBAL_SCOPE]: {
            ...global,
            [model.modelId]: { definition: definitionOf(model) },
        } });
    });

    delete = (scope: string, modelId: string): Promise<void> => this.enqueue(async () =>
    {
        const entries = this.scope(scope);
        if (!Object.hasOwn(entries, modelId))
            return;
        const next = { ...entries };
        delete next[modelId];
        await this.persist({ ...this.registry, [scope]: next });
    });

    deleteLocal = (formId: string): Promise<void> => this.enqueue(async () =>
    {
        requireFormScope(formId);
        if (!Object.hasOwn(this.registry, formId))
            return;
        const next = { ...this.registry };
        delete next[formId];
        await this.persist(next);
    });

    migrateLegacy = (installed: ReadonlySet<string>): Promise<void> => this.resources.run(() => this.enqueue(async () =>
    {
        if (await storage.getItem(LEGACY_MIGRATED))
            return;

        const global = { ...this.scope(GLOBAL_SCOPE) };
        const legacy = Object.values(global).filter(entry => entry.publisher);
        if (legacy.length)
        {
            if (!(await storage.getItem(LEGACY_BACKUP)))
                await storage.setItem(LEGACY_BACKUP, this.registry);

            const next: Record<string, PackageRegistry[string]> = { ...this.resources.read() };
            for (const { definition, publisher } of legacy)
            {
                if (publisher && installed.has(publisher))
                {
                    requireFormScope(publisher);
                    const snapshot = next[publisher] ?? { published: emptyResources };
                    if (!snapshot.published.models.some(model => model.modelId === definition.modelId))
                        next[publisher] = { ...snapshot, published: { ...snapshot.published, models: [...snapshot.published.models, definition] } };
                    delete global[definition.modelId];
                }
                else
                    global[definition.modelId] = { definition, detachedPublisher: publisher };
            }
            await this.resources.write(next);
            await this.persist({ ...this.registry, [GLOBAL_SCOPE]: global });
        }
        await storage.setItem(LEGACY_MIGRATED, true);
    }));

    private scope(scope: string): Record<string, RegisteredModel>
    {
        return Object.hasOwn(this.registry, scope) ? this.registry[scope] : {};
    }

    private enqueue<T>(work: () => Promise<T>): Promise<T>
    {
        const next = this.pending.then(async () => { await this.initialise(); return work(); });
        this.pending = next.catch(() => undefined);
        return next;
    }

    private async persist(registry: ModelRegistry): Promise<void>
    {
        await storage.setItem(REGISTRY_KEY, registry);
        this.registry = registry;
    }
}

function definitionOf({ modelId, label, controls }: ModelDefinition): ModelDefinition
{
    return structuredClone({ modelId, label, controls });
}

export const modelStore = new ModelStore();
export const ModelContext = createContext(modelStore);
