import localforage from 'localforage';
import type { ModelDefinition } from '../_components/controllist/models/resolveModel';
import type { LookupTable } from './types';
import { requireFormScope } from './lookupKeys';

export type PackageResources = { tables: LookupTable[]; models: ModelDefinition[] };
// pending: the package's mod requests, kept until every row they ask for has been fetched
export type PackageSnapshot = { version?: string; local?: PackageResources; published: PackageResources; pending?: Record<string, unknown> };
export type PackageRegistry = Readonly<Record<string, PackageSnapshot>>;
export const emptyResources: PackageResources = { tables: [], models: [] };

const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'packageResources' });
const REGISTRY_KEY = 'registry';

export class PackageResourceStore
{
    private registry: PackageRegistry = {};
    private opening?: Promise<void>;
    private pending: Promise<unknown> = Promise.resolve();
    private readonly listeners = new Set<() => void>();
    initialised = false;
    private completing = false;

    initialise = (): Promise<void> =>
    {
        this.opening ??= this.load().catch(error => { this.opening = undefined; throw error; });
        return this.opening;
    };

    private async load(): Promise<void>
    {
        this.registry = await storage.getItem<PackageRegistry>(REGISTRY_KEY) ?? {};
        this.initialised = true;
    }

    read = (): PackageRegistry => this.registry;
    isCompleting = (): boolean => this.completing;

    setCompleting = (completing: boolean): void =>
    {
        this.completing = completing;
        this.notify();
    };

    subscribe = (notify: () => void): (() => void) =>
    {
        this.listeners.add(notify);
        return () => { this.listeners.delete(notify); };
    };

    // Intent: coordinator operations hold this queue while validating, staging, persisting and restoring snapshots.
    run = <T>(work: () => Promise<T>): Promise<T> =>
    {
        const operation = this.pending.then(async () => { await this.initialise(); return work(); });
        this.pending = operation.catch(() => undefined);
        return operation;
    };

    write = async (next: PackageRegistry): Promise<void> =>
    {
        for (const id of Object.keys(next))
            requireFormScope(id);
        await storage.setItem(REGISTRY_KEY, next);
        this.registry = next;
        this.notify();
    };

    private notify = (): void =>
    {
        for (const listener of this.listeners)
            listener();
    };
}

export const packageResourceStore = new PackageResourceStore();
