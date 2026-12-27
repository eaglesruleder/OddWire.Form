import { useContext, useEffect, useState } from 'react';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';

import { LookupContext, GLOBAL_SCOPE } from '../../_context';
import type { ControlDef } from '../../_components/controllist';
import { StripLayout } from '../../_components/layout';

import './setCatalog.css';

type CatalogRow = Record<string, unknown>;
type CatalogItem = { name: string; source?: string };
type MetaField = 'collection' | 'session';

export type CatalogSet<TItem> =
    {id: string
    ,source: string
    ,load: () => Promise<TItem[]>
    };

// Intent: everything that differs between 5etools datasets (monsters, spells, ...) — the review/merge flow itself is shared
export type CatalogConfig<TItem extends CatalogItem> =
    {noun: string
    ,sets: CatalogSet<TItem>[]
    ,table: string
    ,keyParam: string
    ,schema: ControlDef[]
    ,metaFields: MetaField[]
    ,keyOf: (item: TItem) => string
    ,mapItems: (items: TItem[], meta: Record<MetaField, string>) => CatalogRow[]
    };

export function SetCatalog<TItem extends CatalogItem>({ config }: { config: CatalogConfig<TItem> })
{
    const { noun, keyParam } = config;
    const store = useContext(LookupContext);
    const [busy, setBusy] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const [sourceLabels, setSourceLabels] = useState<Record<string, string>>({});
    const [loadedSet, setLoadedSet] = useState<CatalogSet<TItem> | null>(null);
    const [loadedItems, setLoadedItems] = useState<TItem[]>([]);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [filter, setFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('');
    const [meta, setMeta] = useState<Record<MetaField, string>>({ collection: '', session: '' });

    useEffect(() =>
    {
        let cancelled = false;

        void loadSourceLabels()
            .then(labels =>
            {
                if (!cancelled)
                    setSourceLabels(labels);
            })
            .catch(() => undefined);

        return () => { cancelled = true; };
    }, []);

    const existing = store.getTable(GLOBAL_SCOPE, config.table)?.rows;
    const conflicts = new Set((existing ?? []).map(row => rowKey(row, keyParam)).filter(Boolean));
    const visibleItems = sortItems(loadedItems, conflicts, config.keyOf)
        .filter(item => item.name.toLowerCase().includes(filter.trim().toLowerCase()));
    const allVisibleSelected = visibleItems.length > 0 && visibleItems.every(item => selected.has(config.keyOf(item)));

    const loadSet = async (set: CatalogSet<TItem>) =>
    {
        setBusy(set.id);
        setStatus(null);

        try
        {
            const label = sourceLabels[set.source] ?? prettySourceCode(set.source);
            const items = await set.load();

            setLoadedSet(set);
            setLoadedItems(items);
            setSelected(new Set());
            setFilter('');
            setStatus(`Loaded ${items.length} ${noun}s from ${label}`);
        }
        catch (e)
        {
            setStatus(e instanceof Error ? e.message : 'Load failed');
        }
        finally
        {
            setBusy(null);
        }
    };

    const importSelected = async () =>
    {
        if (!loadedSet)
            return;

        const picked = loadedItems.filter(item => selected.has(config.keyOf(item)));
        const incoming = config.mapItems(picked, meta);
        const rows = mergeByKey(existing ?? [], incoming, keyParam);

        const table = store.getTable(GLOBAL_SCOPE, config.table);
        try
        {
            await store.saveTable(GLOBAL_SCOPE, { ...table, tableName: config.table, primaryKey: keyParam, schema: config.schema, rows });
        }
        catch (error)
        {
            setStatus(error instanceof Error ? error.message : 'Import failed');
            return;
        }
        setStatus(`Imported ${incoming.length} from ${sourceLabel(loadedSet, sourceLabels)} - table now ${rows.length} (reopen DB Manager to see it)`);
    };

    const toggleItem = (key: string, checked: boolean) =>
        setSelected(values =>
        {
            const next = new Set(values);
            if (checked)
                next.add(key);
            else
                next.delete(key);
            return next;
        });

    const toggleVisible = (checked: boolean) =>
        setSelected(values =>
        {
            const next = new Set(values);
            for (const item of visibleItems)
            {
                if (checked)
                    next.add(config.keyOf(item));
                else
                    next.delete(config.keyOf(item));
            }
            return next;
        });

    return (
        <div className="flex column gap">
            <SourceList
                sets={config.sets}
                busy={busy}
                sourceFilter={sourceFilter}
                sourceLabels={sourceLabels}
                onFilter={setSourceFilter}
                onLoad={loadSet}
            />

            {loadedSet &&
            <Modal show onHide={() => setLoadedSet(null)} centered dialogClassName="popup-dialog" contentClassName="popup-content">
                <StripLayout
                    title={sourceLabel(loadedSet, sourceLabels)}
                    left={<button type="button" className="strip-btn" onClick={() => setLoadedSet(null)}>←</button>}
                    right={<button type="button" className="strip-btn" disabled={selected.size === 0} onClick={importSelected} title="Import selected">✓</button>}
                >
                    <SetReview
                    noun={noun}
                    metaFields={config.metaFields}
                    keyOf={config.keyOf}
                    conflicts={conflicts}
                    meta={meta}
                    filter={filter}
                    loadedSet={loadedSet}
                    selected={selected}
                    sourceLabels={sourceLabels}
                    status={status}
                    visibleItems={visibleItems}
                    allVisibleSelected={allVisibleSelected}
                    onMeta={(field, value) => setMeta(values => ({ ...values, [field]: value }))}
                    onFilter={setFilter}
                    onToggleItem={toggleItem}
                    onToggleVisible={toggleVisible}
                />
                </StripLayout>
            </Modal>
            }

            {!loadedSet && status && <span className="text-muted">{status}</span>}
        </div>
        );
}

function SourceList<TItem>
    ({sets
    ,busy
    ,sourceFilter
    ,sourceLabels
    ,onFilter
    ,onLoad
    }: {
        sets: CatalogSet<TItem>[];
        busy: string | null;
        sourceFilter: string;
        sourceLabels: Record<string, string>;
        onFilter: (value: string) => void;
        onLoad: (set: CatalogSet<TItem>) => void;
        })
{
    const visibleSets = sets.filter(set =>
    {
        const needle = sourceFilter.trim().toLowerCase();
        const label = sourceLabel(set, sourceLabels).toLowerCase();
        return !needle || label.includes(needle) || set.source.toLowerCase().includes(needle);
    });

    return (
        <>
            <Form.Control
                type="text"
                placeholder="Filter sources..."
                value={sourceFilter}
                onChange={event => onFilter(event.target.value)}
            />

            {visibleSets.map(set =>
            {
                const label = sourceLabel(set, sourceLabels);

                return (
                <div key={set.id} className="flex items-center gap">
                    <span className="fill">
                        {label}
                        {label !== set.source && <span className="text-muted"> ({set.source})</span>}
                    </span>
                    <Button
                        size="sm"
                        variant="outline-primary"
                        disabled={busy !== null}
                        onClick={() => onLoad(set)}
                    >
                        {busy === set.id ? 'Loading...' : 'Load'}
                    </Button>
                </div>
                );
            })}
        </>
        );
}

const META_LABEL: Record<MetaField, string> = { collection: 'Collection', session: 'Session' };

type SetReviewProps<TItem> = {
    noun: string;
    metaFields: MetaField[];
    keyOf: (item: TItem) => string;
    conflicts: Set<string>;
    meta: Record<MetaField, string>;
    filter: string;
    loadedSet: CatalogSet<TItem>;
    selected: Set<string>;
    sourceLabels: Record<string, string>;
    status: string | null;
    visibleItems: TItem[];
    allVisibleSelected: boolean;
    onMeta: (field: MetaField, value: string) => void;
    onFilter: (value: string) => void;
    onToggleItem: (key: string, checked: boolean) => void;
    onToggleVisible: (checked: boolean) => void;
    };

function SetReview<TItem extends CatalogItem>(props: SetReviewProps<TItem>)
{
    return (
        <div className="set-import-review">
            <div className="set-import-tools">
                <Form.Control
                    className="set-import-filter"
                    type="text"
                    placeholder={`Filter ${props.noun}s...`}
                    value={props.filter}
                    onChange={event => props.onFilter(event.target.value)}
                />
                <Form.Check
                    className="set-import-select-all"
                    type="checkbox"
                    label={`${props.allVisibleSelected ? 'Deselect' : 'Select'} visible`}
                    checked={props.allVisibleSelected}
                    onChange={event => props.onToggleVisible(event.target.checked)}
                />
                {props.metaFields.map(field =>
                    <Form.Group key={field} className="set-import-meta-field">
                        <Form.Label>{META_LABEL[field]}</Form.Label>
                        <Form.Control
                            type="text"
                            value={props.meta[field]}
                            onChange={event => props.onMeta(field, event.target.value)}
                        />
                    </Form.Group>
                )}
            </div>

            {props.status && <span className="text-muted">{props.status}</span>}

            <div className="set-import-list">
                {props.visibleItems.map(item =>
                {
                    const key = props.keyOf(item);
                    const conflict = props.conflicts.has(key);

                    return (
                    <label key={`${item.source ?? props.loadedSet.source}-${item.name}`} className={['set-import-row', conflict ? 'conflict' : ''].filter(Boolean).join(' ')}>
                        <span className="set-import-name">{item.name}</span>
                        <span className="set-import-check">
                            {conflict && <span className="set-import-warning" title={`This ${props.noun} already exists`}>!</span>}
                            <Form.Check
                                type="checkbox"
                                aria-label={`Import ${item.name}`}
                                checked={props.selected.has(key)}
                                onChange={event => props.onToggleItem(key, event.target.checked)}
                            />
                        </span>
                    </label>
                    );
                })}
            </div>
        </div>
        );
}

type SourceMeta = {
    name?: string;
    id?: string;
    source?: string;
    };

type SourceMetaPayload = {
    book?: SourceMeta[];
    adventure?: SourceMeta[];
    };

async function loadSourceLabels(): Promise<Record<string, string>>
{
    const [books, adventures] = await Promise.all([
        loadSourceMeta('https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/master/data/books.json', 'book'),
        loadSourceMeta('https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/master/data/adventures.json', 'adventure')
    ]);

    const labels: Record<string, string> = {};

    for (const item of [...books, ...adventures])
    {
        if (item.name && item.source)
            labels[item.source] = item.name;
        if (item.name && item.id)
            labels[item.id] = item.name;
    }

    return labels;
}

async function loadSourceMeta(url: string, key: 'book' | 'adventure'): Promise<SourceMeta[]>
{
    const response = await fetch(url);

    if (!response.ok)
        return [];

    const payload = await response.json() as SourceMetaPayload;
    return payload[key] ?? [];
}

function sourceLabel(set: { source: string }, sourceLabels: Record<string, string>): string
{
    return sourceLabels[set.source] ?? prettySourceCode(set.source);
}

function prettySourceCode(source: string): string
{
    return source
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/-/g, ' - ');
}

function mergeByKey(existing: CatalogRow[], incoming: CatalogRow[], keyParam: string): CatalogRow[]
{
    const byKey = new Map<string, CatalogRow>();

    for (const row of [...existing, ...incoming])
        byKey.set(rowKey(row, keyParam), row);

    return [...byKey.values()];
}

function rowKey(row: CatalogRow, keyParam: string): string
{
    return String(row[keyParam] ?? '');
}

function sortItems<TItem extends CatalogItem>(items: TItem[], conflicts: Set<string>, keyOf: (item: TItem) => string): TItem[]
{
    return [...items].sort((a, b) =>
    {
        const conflictSort = Number(conflicts.has(keyOf(b))) - Number(conflicts.has(keyOf(a)));
        return conflictSort || a.name.localeCompare(b.name);
    });
}
