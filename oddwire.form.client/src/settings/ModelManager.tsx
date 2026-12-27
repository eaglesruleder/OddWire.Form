import { useContext, useReducer, useRef, useState } from 'react';
import Button from 'react-bootstrap/Button';
import { ModelContext } from '../_context/ModelContext';
import { FormContext } from '../_context/FormContext';
import { GLOBAL_SCOPE } from '../_context/types';
import { FormImageContext } from '../_context/FormImageContext';
import { LookupContext } from '../_context/LookupContext';
import { preparePackageAssets } from '../_context/preparePackageAssets';
import { resolveModel, validateModel } from '../_components/controllist/models/resolveModel';
import type { ModelDefinition, ModelMap, ModelPath } from '../_components/controllist/models/resolveModel';
import type { ControlDef } from '../_components/controllist/controls/controlTypes';
import { SettingsPane } from './SettingsPane';
import { loadFormPackage } from './FormManager/formPackages';
import { bundledPackageUrls } from './FormManager/bundledPackageUrls';
import './FormManager/formManager.css';

const starter = { modelId: '', label: '', controls: [] };
const json = (value: unknown) => JSON.stringify(value, null, 2);

export function ModelManager()
{
    const store = useContext(ModelContext);
    const images = useContext(FormImageContext);
    const { get: getTables } = useContext(LookupContext);
    const { list: listForms } = useContext(FormContext);
    const [expanded, setExpanded] = useState(false);
    const [editing, setEditing] = useState<string>();
    const [draft, setDraft] = useState(json(starter));
    const [message, setMessage] = useState('');
    const [refreshing, setRefreshing] = useState<string>();
    const editor = useRef<HTMLTextAreaElement>(null);
    const [, refresh] = useReducer(value => value + 1, 0);
    const entries = store.list(GLOBAL_SCOPE);
    const publishers = new Map<string | undefined, typeof entries>();
    for (const entry of entries)
    {
        const group = publishers.get(entry.publisher);
        if (group)
            group.push(entry);
        else
            publishers.set(entry.publisher, [entry]);
    }
    const formNames = new Map(listForms().map(form => [form.formId, form.label]));

    const newModel = () =>
    {
        setEditing(undefined);
        setDraft(json(starter));
        setMessage('');
    };

    const save = async () =>
    {
        try
        {
            const model: unknown = JSON.parse(draft);
            validateModel(model);
            if (editing && editing !== model.modelId)
                throw new Error('Model IDs cannot be renamed. Use New model to register a separate ID.');
            const global = store.get();
            if (Object.hasOwn(global, model.modelId)
                && !window.confirm(`Replace "${model.modelId}" for all consuming forms on their next load?`))
                return;
            const warning = firstDiagnostic(model, { ...global, [model.modelId]: model });
            await store.saveGlobal(model);
            refresh();
            setEditing(model.modelId);
            setMessage(warning ? `Saved. ${warning}` : 'Model saved.');
        }
        catch (error)
        {
            setMessage(error instanceof Error ? error.message : 'Could not save model.');
        }
    };

    const remove = async (modelId: string) =>
    {
        if (!window.confirm(`Delete "${modelId}"? Consuming forms will use their fallback or show an error next time they open.`))
            return;
        try
        {
            await store.delete(GLOBAL_SCOPE, modelId);
            refresh();
            if (editing === modelId)
                newModel();
            setMessage('Model deleted.');
        }
        catch (error)
        {
            setMessage(error instanceof Error ? error.message : 'Could not delete model.');
        }
    };

    const refreshPublisher = async (publisher: string) =>
    {
        setRefreshing(publisher);
        setMessage('');
        try
        {
            const catalogue = await Promise.allSettled(bundledPackageUrls.map(loadFormPackage));
            const found = catalogue.find(result => result.status === 'fulfilled' && result.value.form.formId === publisher);
            if (found?.status !== 'fulfilled')
                throw new Error('The publishing form package is unavailable.');
            const staged = await preparePackageAssets(found.value, images, store.get(), getTables());
            await store.install(publisher, staged.pkg.models, async () => undefined, staged.saveImages);
            refresh();
            setMessage('Published models refreshed.');
        }
        catch (error)
        {
            setMessage(error instanceof Error ? error.message : 'Could not refresh published models.');
        }
        finally
        {
            setRefreshing(undefined);
        }
    };

    const show = (definition: ModelDefinition) =>
    {
        setEditing(definition.modelId);
        setDraft(json(definition));
        setMessage('');
        editor.current?.focus();
    };

    return (
        <SettingsPane title="Model Manager" expanded={expanded} onToggle={() => setExpanded(!expanded)}>
            {[...publishers].map(([publisher, entries]) => (
                <section className="mb-3" key={publisher ?? '_app'}>
                    <div className="form-manager-row">
                        <h4 className="fill h6 mb-0">{publisher ? formNames.get(publisher) ?? 'Uninstalled publisher' : 'App models'}</h4>
                        {publisher &&
                            <Button size="sm" variant="outline-secondary" disabled={refreshing !== undefined}
                                onClick={() => void refreshPublisher(publisher)}>{refreshing === publisher ? 'Refreshing…' : 'Refresh'}</Button>
                        }
                    </div>
                    <ul className="list-unstyled mb-0">
                        {entries.map(({ definition }) => (
                            <li key={definition.modelId} className="form-manager-row">
                                <span className="fill">{definition.label || definition.modelId}</span>
                                <Button size="sm" variant="outline-secondary" onClick={() => show(definition)}>Show</Button>
                                <Button size="sm" variant="outline-danger" onClick={() => void remove(definition.modelId)}>Delete</Button>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            <h4 className="h6 mt-2">Import Model</h4>
            <textarea ref={editor} aria-label="Model JSON" className="form-control font-monospace" rows={9} value={draft}
                onChange={event => setDraft(event.target.value)} />
            <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
                <Button size="sm" onClick={() => void save()}>Save</Button>
                <input className="form-control" type="file" accept=".json,application/json" onChange={async event =>
                {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (!file)
                        return;
                    try
                    {
                        setDraft(await file.text());
                        setEditing(undefined);
                        setMessage('Review the JSON before saving.');
                    }
                    catch (error)
                    {
                        setMessage(error instanceof Error ? error.message : 'Could not read model file.');
                    }
                }} aria-label="Choose model JSON file" style={{ width: 'auto', maxWidth: '100%' }} />
                {editing && <>
                    <Button size="sm" variant="outline-secondary" onClick={newModel}>New model</Button>
                    <Button size="sm" variant="outline-secondary" onClick={() =>
                    {
                        const definition = store.get()[editing];
                        if (definition)
                            download(definition);
                    }}>Download JSON</Button>
                </>}
            </div>
            {message && <p className="mt-2" role="status">{message}</p>}
        </SettingsPane>
    );
}

function firstDiagnostic(model: ModelDefinition, models: ModelMap): string | undefined
{
    function visit(controls: ControlDef[], path: ModelPath): string | undefined
    {
        for (const control of controls)
        {
            if (control.type === 'model')
            {
                const result = resolveModel(control, models, path);
                if (result.diagnostic)
                    return result.diagnostic;
                const child = visit(result.controls ?? [], result.path);
                if (child)
                    return child;
            }
            else if (control.type === 'tab' || control.type === 'popup' || control.type === 'looper' || control.type === 'collapsible' || control.type === 'layoutColumn')
            {
                const child = visit(control.controls, path);
                if (child)
                    return child;
            }
        }
    }
    return visit(model.controls, [model.modelId]);
}

function download(model: ModelDefinition): void
{
    const url = URL.createObjectURL(new Blob([json(model)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${model.modelId}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}
