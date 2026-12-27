import { useContext, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import Button from 'react-bootstrap/Button';
import { ModelContext } from '../_context/ModelContext';
import { FormContext } from '../_context/FormContext';
import { GLOBAL_SCOPE } from '../_context/types';
import { installFormPackage } from '../_context/installFormPackage';
import { usePackageInstaller } from './FormManager/usePackageInstaller';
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
    const installer = usePackageInstaller();
    const registry = useSyncExternalStore(store.resources.subscribe, store.resources.read);
    const { list: listForms } = useContext(FormContext);
    const [expanded, setExpanded] = useState(false);
    const [editing, setEditing] = useState<string>();
    const [inspecting, setInspecting] = useState<ModelDefinition>();
    const [draft, setDraft] = useState(json(starter));
    const [message, setMessage] = useState('');
    const [refreshing, setRefreshing] = useState<string>();
    const editor = useRef<HTMLTextAreaElement>(null);
    const [, refresh] = useReducer(value => value + 1, 0);
    const appEntries = store.list(GLOBAL_SCOPE);
    const publishers = Object.entries(registry).filter(([, snapshot]) => snapshot.published.models.length);
    const formNames = new Map(listForms().map(form => [form.formId, form.label]));

    const newModel = () =>
    {
        setEditing(undefined);
        setInspecting(undefined);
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
            const shadowed = Object.values(registry).some(snapshot => snapshot.published.models.some(entry => entry.modelId === model.modelId));
            if (appEntries.some(entry => entry.definition.modelId === model.modelId)
                && !window.confirm(`Replace the app model "${model.modelId}"?`))
                return;
            const warning = firstDiagnostic(model, { ...global, [model.modelId]: model });
            await store.saveGlobal(model);
            refresh();
            setEditing(model.modelId);
            setMessage(shadowed ? 'App model saved. A package currently takes precedence.' : warning ? `Saved. ${warning}` : 'Model saved.');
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
            await installFormPackage(found.value, installer, true);
            setInspecting(undefined);
            refresh();
            setMessage('Package refreshed. Existing instances were kept.');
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

    const show = (definition: ModelDefinition, published = false) =>
    {
        setInspecting(published ? definition : undefined);
        setEditing(published ? undefined : definition.modelId);
        setDraft(json(definition));
        setMessage('');
        editor.current?.focus();
    };

    return (
        <SettingsPane title="Model Manager" expanded={expanded} onToggle={() => setExpanded(!expanded)}>
            {publishers.map(([publisher, snapshot]) => (
                <section className="mb-3" key={publisher}>
                    <div className="form-manager-row">
                        <h4 className="fill h6 mb-0">{formNames.get(publisher) ?? publisher}</h4>
                        <Button size="sm" variant="outline-secondary" disabled={refreshing !== undefined}
                            onClick={() => void refreshPublisher(publisher)}>{refreshing === publisher ? 'Refreshing…' : 'Refresh package'}</Button>
                    </div>
                    <ul className="list-unstyled mb-0">
                        {snapshot.published.models.map(definition => (
                            <li key={definition.modelId} className="form-manager-row">
                                <span className="fill">{definition.label || definition.modelId}</span>
                                <Button size="sm" variant="outline-secondary" onClick={() => show(definition, true)}>Show</Button>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {!!appEntries.length &&
            <section className="mb-3">
                <h4 className="h6">App models</h4>
                <ul className="list-unstyled mb-0">
                    {appEntries.map(({ definition, detachedPublisher }) => (
                        <li key={definition.modelId} className="form-manager-row">
                            <span className="fill">
                                {definition.label || definition.modelId}
                                {detachedPublisher && <span className="text-muted"> · Recovered from {formNames.get(detachedPublisher) ?? detachedPublisher}</span>}
                                {publishers.some(([, snapshot]) => snapshot.published.models.some(model => model.modelId === definition.modelId)) &&
                                    <span className="text-muted"> · Shadowed by a package</span>}
                            </span>
                            <Button size="sm" variant="outline-secondary" onClick={() => show(definition)}>Show</Button>
                            <Button size="sm" variant="outline-danger" onClick={() => void remove(definition.modelId)}>Delete</Button>
                        </li>
                    ))}
                </ul>
            </section>}
            <h4 className="h6 mt-2">{inspecting ? `Published model: ${inspecting.modelId}` : 'Import Model'}</h4>
            <textarea ref={editor} aria-label="Model JSON" className="form-control font-monospace" rows={9} value={draft} readOnly={!!inspecting}
                onChange={event => setDraft(event.target.value)} />
            <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
                {inspecting
                    ? <Button size="sm" onClick={() => setInspecting(undefined)}>Copy to app models</Button>
                    : <Button size="sm" onClick={() => void save()}>Save</Button>
                }
                <input className="form-control" type="file" accept=".json,application/json" onChange={async event =>
                {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (!file)
                        return;
                    try
                    {
                        setDraft(await file.text());
                        setInspecting(undefined);
                        setEditing(undefined);
                        setMessage('Review the JSON before saving.');
                    }
                    catch (error)
                    {
                        setMessage(error instanceof Error ? error.message : 'Could not read model file.');
                    }
                }} aria-label="Choose model JSON file" style={{ width: 'auto', maxWidth: '100%' }} />
                {(editing || inspecting) && <>
                    <Button size="sm" variant="outline-secondary" onClick={newModel}>New model</Button>
                    <Button size="sm" variant="outline-secondary" onClick={() =>
                    {
                        const definition = inspecting ?? appEntries.find(entry => entry.definition.modelId === editing)?.definition;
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
