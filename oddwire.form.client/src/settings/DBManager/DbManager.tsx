import { useContext, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import Button from 'react-bootstrap/Button';

import type { ControlDef, TabSection } from '../../_components/controllist';
import type { LookupTable } from '../../_context';

import { LookupContext, GLOBAL_SCOPE } from '../../_context';
import { ControlTab } from '../../_components/controllist';
import { ControlDropdown } from '../../_components/controllist/controls';
import { MonsterImportPopup, SpellImportPopup } from '../../mods/5etools';
import { MONSTER_TABLE } from '../../mods/5etools/monsterMapper';
import { lookupKeyParam } from '../../_context/lookupOverlay';
import { FormContext } from '../../_context/FormContext';
import { packageResourceStore } from '../../_context/PackageResourceStore';
import { SettingsPane } from '../SettingsPane';
import { ImportFromFileButton } from './ImportFromFileButton';
import { DbSchemaEditor } from './DbSchemaEditor';
import { DbRowEditor } from './DbRowEditor';
import { DupResolvePopup } from './DupResolvePopup';
import type { Collision } from './DupResolvePopup';
import { keyOf, rowLabel, mergeRows, collisionsOf } from './rowUtils';
import './dbManager.css';

type PendingImport = { name: string; table: LookupTable; rows: Record<string, unknown>[]; keyParam: string; collisions: Collision[] };

const ADD_NEW = '__addNew';

// Intent: global scope only this phase — form-local tables are a later layer; the store already merges both
export function DbManager()
{
    const store = useContext(LookupContext);
    const { list: listForms } = useContext(FormContext);
    const registry = useSyncExternalStore(packageResourceStore.subscribe, packageResourceStore.read);
    const publishers = Object.entries(registry).filter(([, snapshot]) => snapshot.published.tables.length);
    const formNames = new Map(listForms().map(form => [form.formId, form.label]));

    const [expanded, setExpanded] = useState(true);
    const [selected, setSelected] = useState<string | null>(null);
    const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
    const [, bumpRender] = useReducer(tick => tick + 1, 0);

    const tables = store.listTables(GLOBAL_SCOPE);
    const selectedTable = selected ? store.getTable(GLOBAL_SCOPE, selected) : undefined;
    const schema = useMemo(() => selectedTable?.tableName === MONSTER_TABLE
        ? selectedTable.schema.map(control => control.param === 'passive' && /^passive\s+perception$/i.test(control.label ?? '')
            ? { ...control, label: 'PP' }
            : control)
        : selectedTable?.schema, [selectedTable]);

    const persist = async (mutate: Promise<unknown>) =>
    {
        try
        {
            await mutate;
            bumpRender();
        }
        catch (error)
        {
            window.alert(error instanceof Error ? error.message : 'Lookup update failed');
        }
    };

    const saveTable = (table: LookupTable) =>
        persist(store.saveTable(GLOBAL_SCOPE, table));

    const onCreate = () =>
    {
        const name = window.prompt('New table name')?.trim();

        if (!name || tables.some(table => table.tableName === name))
            return;

        void saveTable({ tableName: name, schema: [], rows: [] });
        setSelected(name);
    };

    // Intent: the picker's "Add New" option routes to create; any other value selects that table
    const onPick = (value: string) =>
        value === ADD_NEW ? onCreate() : setSelected(value || null);

    // Intent: new table → infer schema + add all; existing table → upsert, deferring key collisions to the resolve popup
    const onImport = (rows: Record<string, unknown>[]) =>
    {
        const name = window.prompt('Import into table name')?.trim();

        if (!name)
            return;

        const table = store.getTable(GLOBAL_SCOPE, name);

        if (!table)
        {
            void persist(store.importRows(GLOBAL_SCOPE, name, rows));
            setSelected(name);
            return;
        }

        const keyParam = lookupKeyParam(table);
        const collisions = collisionsOf(table.rows, rows, keyParam);

        if (collisions.length === 0)
        {
            void saveTable({ ...table, rows: mergeRows(table.rows, rows, keyParam, new Set()) });
            setSelected(name);
            return;
        }

        setPendingImport({ name, table, rows, keyParam, collisions: collisions.map(row =>
            ({ key: keyOf(row, keyParam), label: rowLabel(table.schema, keyParam, table.rows.find(existing => keyOf(existing, keyParam) === keyOf(row, keyParam)) ?? row) })) });
    };

    const onResolveImport = (overwriteKeys: Set<string>) =>
    {
        if (!pendingImport)
            return;

        void saveTable({ ...pendingImport.table, rows: mergeRows(pendingImport.table.rows, pendingImport.rows, pendingImport.keyParam, overwriteKeys) });
        setSelected(pendingImport.name);
        setPendingImport(null);
    };

    const onDelete = () =>
    {
        if (!selected || !window.confirm(`Delete table "${selected}"?`))
            return;

        void persist(store.deleteTable(GLOBAL_SCOPE, selected));
        setSelected(null);
    };

    // Intent: Clear resets the selected table's rows (keeps the table + schema); Delete removes the whole table
    const onClear = () =>
    {
        if (!selectedTable || !window.confirm(`Clear all rows from "${selectedTable.tableName}"?`))
            return;

        void saveTable({ ...selectedTable, rows: [] });
    };

    const onSchemaChange = (schema: ControlDef[]) =>
    {
        if (selectedTable)
            void saveTable({ ...selectedTable, schema });
    };

    const onRowsChange = (rows: Record<string, unknown>[]) =>
    {
        if (selectedTable)
            void saveTable({ ...selectedTable, rows });
    };

    const pickerOptions =
        [...tables.map(table => ({ value: table.tableName, label: table.tableName }))
        ,{ value: ADD_NEW, label: '+ Add New' }
        ];

    const editorTabs: TabSection[] =
        [{param: 'model'
         ,label: 'Edit Model'
         ,disabled: !selectedTable
         ,content: selectedTable && schema && <DbSchemaEditor key={selectedTable.tableName} schema={schema} primaryKey={selectedTable.primaryKey} onChange={onSchemaChange} />
         }
        ,{param: 'rows'
         ,label: 'Edit Rows'
         ,disabled: !selectedTable
         ,content: selectedTable && schema && <DbRowEditor key={selectedTable.tableName} schema={schema} primaryKey={selectedTable.primaryKey} rows={selectedTable.rows} onChange={onRowsChange} />
         }
        ];

    // Intent: Clear only shows while open (it acts on the open editor's table); Import stays available either way
    const headerActions =
        <>
            {expanded &&
            <Button variant="danger" disabled={!selectedTable} onClick={onClear}>Clear</Button>
            }
            <ImportFromFileButton onImport={onImport} label="Import" className="btn btn-outline-primary" />
            <MonsterImportPopup />
            <SpellImportPopup />
        </>;

    return (
        <>
        <SettingsPane title="DB Manager" expanded={expanded} onToggle={() => setExpanded(open => !open)} headerActions={headerActions}>
            <div className="flex items-center gap mb-3">
                <div className="fill">
                    <ControlDropdown
                        param="__table"
                        label="Table (global)"
                        placeholder="Select a table…"
                        value={selected ?? ''}
                        controls={pickerOptions}
                        onChange={onPick}
                    />
                </div>
                {selected &&
                <Button size="sm" variant="outline-danger" onClick={onDelete}>Delete</Button>
                }
            </div>

            <ControlTab sections={editorTabs} defaultParam="rows" />
            {!!publishers.length &&
            <section className="mt-3">
                <h4 className="h6">Published tables</h4>
                <p className="text-muted">Package rows take precedence over app-global rows. Update the publishing package to change its contribution.</p>
                <ul className="list-unstyled mb-0">
                    {publishers.map(([publisher, snapshot]) => (
                        <li key={publisher} className="mb-2">
                            <strong>{formNames.get(publisher) ?? publisher}</strong>
                            <ul>{snapshot.published.tables.map(table => <li key={table.tableName}>{table.tableName} · {table.rows.length} rows</li>)}</ul>
                        </li>
                    ))}
                </ul>
            </section>}
        </SettingsPane>

        {pendingImport &&
        <DupResolvePopup collisions={pendingImport.collisions} onAccept={onResolveImport} onCancel={() => setPendingImport(null)} />
        }
        </>
        );
}
