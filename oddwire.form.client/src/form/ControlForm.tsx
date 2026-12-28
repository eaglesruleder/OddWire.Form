import { useMemo, useReducer } from 'react';
import type { ReactNode } from 'react';
import Form from 'react-bootstrap/Form';

import type { InstanceChange } from '../_context/InstanceEntity';
import type { FormDefinition, FormInstance, LookupTable } from '../_context/types';
import type { FormImageContextValue } from '../_context/formImages';
import type { ModelMap } from '../_components/controllist/models/resolveModel';

import { InstanceEntity } from '../_context/InstanceEntity';
import { FormActionsContext } from '../_context/FormActionsContext';
import { FormImageContext, noFormImages } from '../_context/formImages';
import { ControlList, ControlTab, DbContext, buildRootTabSections } from '../_components/controllist';
import { ModelRenderContext } from '../_components/controllist/models/ModelRenderContext';

export type FormRootTab = {
    param: string;
    label: string;
    content: ReactNode;
    disabled?: boolean;
    };

type FormBodyProps = {
    form: FormDefinition;
    db?: Record<string, LookupTable>;
    models?: ModelMap;
    readonly?: boolean;
    prependRootTabs?: FormRootTab[];
    defaultRootTab?: string;
    };

export type ControlFormProps = FormBodyProps & {
    instance: FormInstance;
    // Intent: receives the whole edited instance; the host stores it and passes it back. Without it the form is read-only.
    onChange?: (instance: FormInstance) => void;
    images?: FormImageContextValue;
    };

const NO_TABLES: Record<string, LookupTable> = {};
const NO_MODELS: ModelMap = {};

// Intent: the host owns saving, so a new image never has to wait for a first save
const hostActions = { requestSave: async () => undefined, isSaved: true };

// Intent: the package boundary. Everything a form needs comes in as props; nothing here may reach a store, a router or a bundled form.
export function ControlForm({ instance, onChange, images = noFormImages, readonly = false, ...body }: ControlFormProps)
{
    const [, bumpRender] = useReducer(tick => tick + 1, 0);
    const { formId } = body.form;
    const entity = useMemo(() => InstanceEntity.from({ ...instance, formId }), [instance, formId]);

    const onControlChange: InstanceChange = (value, key, subkey = 'value') =>
    {
        entity.setValue(key, subkey, value);
        bumpRender();
        onChange?.(entity.instance);
    };

    return (
        <FormImageContext.Provider value={images}>
            <FormActionsContext.Provider value={hostActions}>
                <FormBody {...body} instance={entity} onChange={onControlChange} readonly={readonly || !onChange} />
            </FormActionsContext.Provider>
        </FormImageContext.Provider>
        );
}

// Intent: shared with the web app, whose FormPage holds the live entity itself so it can autosave
export function FormBody({ form, instance, onChange, db = NO_TABLES, models = NO_MODELS, readonly = false, prependRootTabs = [], defaultRootTab }: FormBodyProps & { instance: InstanceEntity; onChange: InstanceChange })
{
    const modelView = useMemo(() => ({ models, path: [] }), [models]);
    const isRootTab = form.controls[0]?.type === 'tab';

    return (
        <ModelRenderContext.Provider value={modelView}>
            <DbContext.Provider value={db}>
                <Form>
                    {isRootTab
                    ?   <ControlTab pageLayout sections={[...prependRootTabs, ...buildRootTabSections(form.controls, instance)]} defaultParam={defaultRootTab} instance={instance} onChange={onChange} readonly={readonly} />
                    :   <ControlList controls={form.controls} instance={instance} onChange={onChange} readonly={readonly} />
                    }
                </Form>
            </DbContext.Provider>
        </ModelRenderContext.Provider>
        );
}
