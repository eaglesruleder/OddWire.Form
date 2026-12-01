import { createContext } from 'react';
import localforage from 'localforage';

import type { ControlDef } from '../_components/controllist';
import type { LookupDatabase, LookupTable } from './types';
import { GLOBAL_SCOPE } from './types';
import { isSafeLookupKey, requireFormScope } from './lookupKeys';
import { definedColumns, indexLookupRows, resolveLookupOverlay, validateLookupIdentity } from './lookupOverlay';
import { MONSTER_KEY, MONSTER_TABLE } from '../mods/5etools/monsterTable';

import modelLookup from './data/lookup/model.json';
import onLotLookup from './data/lookup/onlot.json';

const DB_KEY = 'db';

const seedTables =
    [modelLookup
    ,onLotLookup
    ] as unknown as LookupTable[];

const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'lookup' });

export type LookupContextValue = {
    // Intent: one aggregated map per form — global tables overlaid by form-local ones
    get: (formId?: string) => Record<string, LookupTable>;
    validateScope?: (formId: string, tables: LookupTable[]) => void;
    replaceScope: (formId: string, tables: LookupTable[]) => Promise<void>;
    deleteScope: (formId: string) => Promise<void>;
    listTables: (scope: string) => LookupTable[];
    getTable: (scope: string, tableName: string) => LookupTable | undefined;
    saveTable: (scope: string, table: LookupTable) => Promise<void>;
    deleteTable: (scope: string, tableName: string) => Promise<void>;
    importRows: (scope: string, tableName: string, rows: Record<string, unknown>[], schema?: ControlDef[]) => Promise<void>;
    };

class LookupStore implements LookupContextValue
{
    initialised = false;
    db: LookupDatabase = {};

    private opening?: Promise<void>;
    private pending: Promise<unknown> = Promise.resolve();
    private readonly diagnostics = new Set<string>();

    async initialise()
    {
        if (this.initialised)
            return;

        this.opening ??= this.load().finally(() => { this.opening = undefined; });
        await this.opening;
    }

    private async load()
    {
        const stored = await storage.getItem<LookupDatabase>(DB_KEY);
        const global = stored?.[GLOBAL_SCOPE];
        const monster = global?.[MONSTER_TABLE];
        if (!stored || !Object.hasOwn(stored, GLOBAL_SCOPE))
        {
            const seeds = Object.fromEntries(seedTables.map(table => [table.tableName, this.prepareTable(table)]));
            await this.persist({ ...stored, [GLOBAL_SCOPE]: seeds });
        }
        else
        {
            this.db = stored;
            if (monster && monster.primaryKey === undefined)
            {
                try
                {
                    indexLookupRows(monster, MONSTER_KEY);
                    await this.persist({ ...stored, [GLOBAL_SCOPE]: { ...global, [MONSTER_TABLE]: { ...monster, primaryKey: MONSTER_KEY } } });
                }
                catch (error)
                {
                    this.report(`Could not register the global Monster key "${MONSTER_KEY}": ${errorMessage(error)}`);
                }
            }
        }
        this.initialised = true;
    }

    get = (formId?: string): Record<string, LookupTable> =>
    {
        const merged = { ...this.scope(GLOBAL_SCOPE) };
        if (!formId || formId === GLOBAL_SCOPE)
            return merged;

        for (const [name, local] of Object.entries(this.scope(formId)))
        {
            if (local.mergeMode === undefined || local.mergeMode === 'replace')
            {
                merged[name] = local;
                continue;
            }

            const base = Object.hasOwn(merged, name) ? merged[name] : undefined;
            try
            {
                if (local.mergeMode !== 'overlay')
                    throw new Error('Invalid lookup merge mode');
                merged[name] = resolveLookupOverlay(base, local);
                if (!base)
                    this.report(`Lookup overlay "${name}" in "${formId}" has no global base. Only local rows are available.`);
            }
            catch (error)
            {
                this.report(`Lookup overlay "${name}" in "${formId}" was skipped: ${errorMessage(error)}`);
                if (base && !this.validBase(base, base.primaryKey ?? local.primaryKey))
                    delete merged[name];
            }
        }
        return merged;
    };

    validateScope = (formId: string, tables: LookupTable[]): void =>
    {
        requireFormScope(formId);
        const names = new Set<string>();
        for (const table of tables)
        {
            if (!isSafeLookupKey(table.tableName) || names.has(table.tableName))
                throw new Error('Invalid or duplicate lookup table name');
            names.add(table.tableName);
            this.validateTable(formId, table);
        }
    };

    replaceScope = (formId: string, tables: LookupTable[]): Promise<void> => this.write(async () =>
    {
        this.validateScope(formId, tables);
        const next = { ...this.db };
        if (tables.length)
            next[formId] = Object.fromEntries(tables.map(table => [table.tableName, this.prepareTable(table)]));
        else
            delete next[formId];
        await this.persist(next);
    });

    deleteScope = (formId: string): Promise<void> => this.write(async () =>
    {
        requireFormScope(formId);
        if (!Object.hasOwn(this.db, formId))
            return;
        const next = { ...this.db };
        delete next[formId];
        await this.persist(next);
    });

    listTables = (scope: string): LookupTable[] =>
        Object.values(this.scope(scope));

    getTable = (scope: string, tableName: string): LookupTable | undefined =>
    {
        const tables = this.scope(scope);
        return Object.hasOwn(tables, tableName) ? tables[tableName] : undefined;
    };

    saveTable = (scope: string, table: LookupTable): Promise<void> => this.write(() => this.save(scope, table));

    private async save(scope: string, table: LookupTable): Promise<void>
    {
        const existing = this.getTable(scope, table.tableName);
        const next = { ...table, primaryKey: table.primaryKey ?? existing?.primaryKey, mergeMode: table.mergeMode ?? existing?.mergeMode };
        if (existing?.primaryKey && next.primaryKey !== existing.primaryKey)
            throw new Error('Changing an existing lookup primary key is not supported');
        this.validateTable(scope, next);
        await this.persist({ ...this.db, [scope]: { ...this.scope(scope), [table.tableName]: this.prepareTable(next) } });
    }

    deleteTable = (scope: string, tableName: string): Promise<void> => this.write(async () =>
    {
        const scopeTables = { ...this.scope(scope) };
        delete scopeTables[tableName];
        await this.persist({ ...this.db, [scope]: scopeTables });
    });

    // Intent: replace rows without discarding explicit identity or other table metadata.
    importRows = (scope: string, tableName: string, rows: Record<string, unknown>[], schema?: ControlDef[]): Promise<void> => this.write(() =>
    {
        const existing = this.getTable(scope, tableName);
        return this.save(scope, { ...existing, tableName, schema: schema ?? existing?.schema ?? inferSchema(rows), rows });
    });

    private validateTable(scope: string, table: LookupTable): void
    {
        if (table.schema.some(control => control.type === 'model'))
            throw new Error('Models cannot be used as lookup table columns');
        try
        {
            validateLookupIdentity(table);
            if (table.mergeMode === 'overlay')
            {
                requireFormScope(scope);
                resolveLookupOverlay(this.getTable(GLOBAL_SCOPE, table.tableName), table);
            }
        }
        catch (error)
        {
            throw new Error(`Lookup "${table.tableName}": ${errorMessage(error)}`, { cause: error });
        }
    }

    private prepareTable(table: LookupTable): LookupTable
    {
        const rows = table.mergeMode === 'overlay' ? table.rows.map(definedColumns) : table.rows;
        return { ...table, rows, lastUpdated: new Date().toISOString() };
    }

    private scope(scope: string): Record<string, LookupTable>
    {
        return Object.hasOwn(this.db, scope) ? this.db[scope] : {};
    }

    private validBase(base: LookupTable, key?: string): boolean
    {
        try
        {
            if (key)
                indexLookupRows(base, key);
            return true;
        }
        catch
        {
            return false;
        }
    }

    private report(message: string): void
    {
        if (!this.diagnostics.has(message))
        {
            this.diagnostics.add(message);
            console.warn(message);
        }
    }

    private write(mutate: () => Promise<void>): Promise<void>
    {
        const next = this.pending.then(mutate);
        this.pending = next.catch(() => undefined);
        return next;
    }

    private async persist(db: LookupDatabase): Promise<void>
    {
        await storage.setItem(DB_KEY, db);
        this.db = db;
        this.diagnostics.clear();
    }
}

function errorMessage(error: unknown): string
{
    return error instanceof Error ? error.message : String(error);
}

// Intent: no schema given — infer a text column per key on the first row so the row editor still renders
function inferSchema(rows: Record<string, unknown>[]): ControlDef[]
{
    const first = rows[0] ?? {};

    return Object.keys(first).map(param =>
        ({ type: 'text', param, label: param } as ControlDef));
}

export const lookupStore = new LookupStore();

export const LookupContext = createContext<LookupContextValue>(lookupStore);
