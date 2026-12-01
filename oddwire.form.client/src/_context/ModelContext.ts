import { createContext } from 'react';
import localforage from 'localforage';
import { validateModel } from '../_components/controllist/models/resolveModel';
import type { ModelDefinition, ModelMap, PackagedModelDefinition } from '../_components/controllist/models/resolveModel';
import { requireFormScope } from './lookupKeys';
import { GLOBAL_SCOPE } from './types';

type RegisteredModel = { definition: ModelDefinition; publisher?: string };
type ModelRegistry = Record<string, Record<string, RegisteredModel>>;
const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'models' });
const REGISTRY_KEY = 'registry';

export class ModelStore
{
    private registry: ModelRegistry = {};
    private loading?: Promise<void>;
    private pending: Promise<unknown> = Promise.resolve();
    initialised = false;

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
        Object.fromEntries(Object.entries({
            ...this.scope(GLOBAL_SCOPE),
            ...(formId ? this.scope(formId) : {}),
        }).map(([id, entry]) => [id, entry.definition]));

    list = (scope: string): RegisteredModel[] => Object.values(this.scope(scope));

    saveGlobal = (model: ModelDefinition): Promise<void> => this.enqueue(async () =>
    {
        validateModel(model);
        const global = this.scope(GLOBAL_SCOPE);
        await this.persist({ ...this.registry, [GLOBAL_SCOPE]: {
            ...global,
            [model.modelId]: { definition: definitionOf(model), publisher: Object.hasOwn(global, model.modelId) ? global[model.modelId].publisher : undefined },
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

    install = <T>(formId: string, models: PackagedModelDefinition[], work: () => Promise<T>, beforePersist?: () => Promise<void>): Promise<T> => this.enqueue(async () =>
    {
        requireFormScope(formId);
        const previous = this.registry;
        const next = this.packageRegistry(formId, models);
        await beforePersist?.();
        if (next === previous)
            return work();

        await this.persist(next);
        try
        {
            return await work();
        }
        catch (error)
        {
            try { await this.persist(previous); }
            catch (rollback) { throw new AggregateError([error, rollback], 'Form installation and model registration rollback failed', { cause: rollback }); }
            throw error;
        }
    });

    private packageRegistry(formId: string, models: PackagedModelDefinition[]): ModelRegistry
    {
        if (models.length === 0 && !Object.hasOwn(this.registry, formId))
            return this.registry;

        const local = new Map<string, RegisteredModel>();
        const published = new Map<string, RegisteredModel>();
        const global = this.scope(GLOBAL_SCOPE);
        for (const model of models)
        {
            validateModel(model);
            const entries = model.global ? published : local;
            if (entries.has(model.modelId))
                throw new Error(`Duplicate model "${model.modelId}" in package scope`);
            if (model.global && Object.hasOwn(global, model.modelId) && global[model.modelId].publisher !== formId)
                throw new Error(`Global model "${model.modelId}" is registered by a different owner`);
            entries.set(model.modelId, { definition: definitionOf(model), ...(model.global ? { publisher: formId } : {}) });
        }
        const next = { ...this.registry };
        if (local.size)
            next[formId] = Object.fromEntries(local);
        else
            delete next[formId];
        if (published.size)
            next[GLOBAL_SCOPE] = { ...global, ...Object.fromEntries(published) };
        return next;
    }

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
