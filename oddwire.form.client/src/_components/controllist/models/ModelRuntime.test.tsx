import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { InstanceEntity } from '../../../_context/InstanceEntity';
import { FormImageContext } from '../../../_context/FormImageContext';
import type { FormImageContextValue } from '../../../_context/FormImageContext';
import { flattenInstance } from '../../../export/flattenInstance';
import { ControlList } from '../ControlList';
import type { ControlDef, ModelControlDef } from '../controls/controlTypes';
import { DbContext } from '../lookup/DbContext';
import { ModelRenderContext } from './ModelRenderContext';
import { resolveModel, validateModel } from './resolveModel';
import type { ModelMap } from './resolveModel';

const entry = (param: string): ModelControlDef => ({ type: 'model', param, src: 'shared', controls: [{ type: 'text', param: 'fallback' }] });
const models: ModelMap = {
    shared: { modelId: 'shared', controls: [
        { type: 'dropdown', param: 'kind', dbOptions: { table: 'kinds', valueParam: 'id', labelParam: 'name', fill: true } },
        { type: 'text', param: 'name' },
    ] },
};
const db = { kinds: { tableName: 'kinds', schema: [], rows: [{ id: 'a', name: 'Selected' }] } };

it('scopes lookup fills to one model occurrence in one row and respects readonly', () =>
{
    const controls: ControlDef[] = [{ type: 'looper', param: 'rows', controls: [entry('left'), entry('right')] }];
    const root = new InstanceEntity({ controls: [{ param: 'rows', value: [
        { controls: [{ param: 'name', value: 'Outer' }] }, { controls: [] },
    ] }] });
    const surface = (readonly = false) => (
        <ModelRenderContext.Provider value={{ models, path: [] }}>
            <DbContext.Provider value={db}>
                <ControlList controls={controls} instance={root} readonly={readonly} onChange={onChange} />
            </DbContext.Provider>
        </ModelRenderContext.Provider>
    );
    const onChange = (value: unknown, param: string, subkey = 'value') =>
    {
        root.setValue(param, subkey, value);
        view.rerender(surface());
    };
    const view = render(surface());
    expect(screen.getAllByRole('combobox')).toHaveLength(4);
    fireEvent.click(screen.getAllByRole('combobox')[0]);
    fireEvent.click(screen.getByRole('option', { name: 'Selected' }));
    expect(screen.getAllByRole('textbox').map(input => (input as HTMLInputElement).value)).toEqual(['Selected', '', '', '']);
    expect(flattenInstance({ formId: 'form', controls }, root, models).values).toEqual({
        rows: [{ left: { kind: 'a', name: 'Selected' }, right: { kind: null, name: null } },
            { left: { kind: null, name: null }, right: { kind: null, name: null } }],
    });
    expect(root.instance.controls[0].value).toMatchObject([
        { controls: expect.arrayContaining([{ param: 'name', value: 'Outer' }]) },
        { controls: [] },
    ]);
    view.rerender(surface(true));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByText('Selected')).toBeVisible();
});

it('uses a whole fallback and recovers previously stored keys when a model is restored', () =>
{
    const controls = [entry('details')];
    const body = new InstanceEntity({ controls: [{ param: 'details', src: 'other', type: 'text', value: {
        controls: [{ param: 'name', value: 'Saved' }, { param: 'fallback', value: 'Different' }],
    } }] });
    const form = { formId: 'form', controls };
    expect(flattenInstance(form, body).values).toEqual({ details: { fallback: 'Different' } });
    expect(flattenInstance(form, body, models).values).toEqual({ details: { kind: null, name: 'Saved' } });

    expect(resolveModel({ ...entry('blank'), src: undefined, controls: [] }, models, []).controls).toEqual([]);
    expect(() => validateModel({ modelId: 'bad', controls: [{ type: 'model', param: 'blank' }] })).toThrow('source or inline');
});

it('allows token edits in model rows and clears only the image owned by that occurrence', async () =>
{
    const controls: ControlDef[] = [{ type: 'looper', param: 'rows', controls: [
        { type: 'model', param: 'details', controls: [{ type: 'image', param: 'token' }] },
    ] }];
    const token = { id: 'blob', thumbnail: 'data:image/png;base64,AA==' };
    const row = (instanceId: string) => ({ instanceId, controls: [{ param: 'details', value: {
        controls: [{ param: 'token', value: token }],
    } }] });
    const root = new InstanceEntity({ formId: 'form', instanceId: 'root', controls: [
        { param: 'rows', value: [row('owner'), row('other')] },
    ] });
    const deleteImage = vi.fn();
    const images: FormImageContextValue = {
        saveImage: vi.fn(),
        getImage: vi.fn(async () => ({
            id: 'blob', formId: 'form', instanceId: 'root', param: 'token',
            occurrence: JSON.stringify([{ looper: 'rows', row: 'owner' }, { model: 'details' }]),
            w: 1, h: 1, mime: 'image/png', blob: new Blob(),
        })),
        deleteImage,
        imagesFor: vi.fn(),
        getObjectUrl: vi.fn(),
        revoke: vi.fn(),
    };
    const change = vi.fn();
    render(
        <FormImageContext.Provider value={images}>
            <ControlList controls={controls} instance={root} onChange={change} />
        </FormImageContext.Provider>);
    expect(screen.getAllByRole('button', { name: 'Open', exact: true })).toHaveLength(2);
    const clear = screen.getAllByRole('button', { name: 'Clear', exact: true });
    fireEvent.click(clear[1]);
    await waitFor(() => expect(change).toHaveBeenCalledTimes(1));
    expect(deleteImage).not.toHaveBeenCalled();
    fireEvent.click(clear[0]);
    await waitFor(() => expect(deleteImage).toHaveBeenCalledWith('blob'));
});

it('terminates recursive references by path and raises errors for missing required models and scoped PDF fields', () =>
{
    const nested: ModelMap = { shared: { modelId: 'shared', controls: [entry('cycle')] } };
    const root = new InstanceEntity({ controls: [] });
    const form = { formId: 'form', controls: [entry('one'), entry('two')] };
    expect(flattenInstance(form, root, nested).values).toEqual({
        one: { cycle: { fallback: null } },
        two: { cycle: { fallback: null } },
    });

    const required: ModelControlDef = { type: 'model', param: 'missing', src: 'unavailable' };
    expect(() => flattenInstance({ ...form, controls: [required] }, root)).toThrow('unavailable');
    const view = render(<ControlList controls={[required]} instance={root} onChange={vi.fn()} />);
    expect(screen.getByText(/Model "unavailable" is unavailable/)).toBeVisible();
    view.unmount();

    const pdf: ModelControlDef = { type: 'model', param: 'print', controls: [{ type: 'text', param: 'field', pdf: { '1': { x: 0, y: 0 } } }] };
    expect(flattenInstance({ ...form, controls: [pdf] }, root).values).toEqual({ print: { field: null } });
    expect(() => flattenInstance({ ...form, controls: [pdf] }, root, {}, true)).toThrow('PDF export does not support model-scoped');
});
