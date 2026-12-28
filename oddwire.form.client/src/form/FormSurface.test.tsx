import { fireEvent, render, screen } from '@testing-library/react';

import type { FormContextValue, FormDefinition, FormImageContextValue, InstanceContextValue, LookupContextValue, PdfTemplateContextValue } from '../_context';
import { FormContext, FormImageContext, InstanceContext, LookupContext, PdfTemplateContext } from '../_context';
import { FormSurface } from './FormPage';

const formContext: FormContextValue = {
    getForm: async formId => ({ formId, label: 'Embedded Form', controls: [] }),
    list: () => [],
    saveForm: async () => 'form',
    deleteForm: async () => undefined
    };

const instanceContext: InstanceContextValue = {
    getInstance: async () => undefined,
    list: () => [],
    save: async () => 'instance',
    deleteInstance: async () => undefined,
    deleteFormInstances: async () => undefined
    };

const lookupContext: LookupContextValue = {
    replaceScope: vi.fn(),
    deleteScope: vi.fn(),
    get: () => ({}),
    listTables: () => [],
    getTable: () => undefined,
    saveTable: async () => undefined,
    deleteTable: async () => undefined,
    importRows: async () => undefined
    };

const imageContext: FormImageContextValue = {
    saveImage: async () => undefined,
    getImage: async () => undefined,
    deleteImage: async () => undefined,
    imagesFor: async () => [],
    getObjectUrl: async () => undefined,
    revoke: () => undefined
    };

const templateContext: PdfTemplateContextValue = {
    getTemplate: async () => undefined,
    saveTemplate: async () => undefined,
    deleteTemplate: async () => undefined
    };

it('renders from host-supplied identity without a Router', async () =>
{
    render(
        <FormContext.Provider value={formContext}>
            <InstanceContext.Provider value={instanceContext}>
                <LookupContext.Provider value={lookupContext}>
                    <PdfTemplateContext.Provider value={templateContext}>
                        <FormImageContext.Provider value={imageContext}>
                            <FormSurface formId="embedded-form" />
                        </FormImageContext.Provider>
                    </PdfTemplateContext.Provider>
                </LookupContext.Provider>
            </InstanceContext.Provider>
        </FormContext.Provider>
        );

    expect(await screen.findByRole('heading', { name: 'Embedded Form' })).toBeInTheDocument();
});

it.each<{ config: FormDefinition['export']; actions: string[] }>([
    { config: {}, actions: [] },
    { config: { json: false }, actions: [] },
    { config: { json: true }, actions: ['Export JSON'] },
    { config: { api: '/api/test', pdf: true }, actions: ['Export API', 'Export PDF'] },
])('shows only enabled export actions for $config', async ({ config, actions }) =>
{
    const forms: FormContextValue = {
        ...formContext,
        getForm: async formId => ({ formId, label: 'Exportable form', controls: [], export: config }),
    };

    render(<FormContext.Provider value={forms}><FormSurface formId="exportable" /></FormContext.Provider>);
    await screen.findByRole('heading', { name: 'Exportable form' });
    if (actions.length === 0)
    {
        expect(screen.getByTitle('Save')).toBeInTheDocument();
        expect(screen.queryByTitle('Export')).not.toBeInTheDocument();
        return;
    }

    fireEvent.click(screen.getByTitle('Export'));
    expect((await screen.findAllByRole('button', { name: /^Export / })).map(button => button.textContent)).toEqual(actions);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
});
