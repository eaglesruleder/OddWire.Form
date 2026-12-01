import { expect, it, vi } from 'vitest';
import { installFormPackage } from './installFormPackage';
import type { FormDefinition, FormInstance } from './types';

const models = {
    install: async <T,>(_formId: string, _models: unknown[], work: () => Promise<T>, beforePersist?: () => Promise<void>) =>
    {
        await beforePersist?.();
        return work();
    },
    get: () => ({}),
};

it('preserves installed seed edits when the publisher opts in and still installs missing seeds', async () =>
{
    const saveInstance = vi.fn();
    const getInstance = vi.fn(async (id: string) => id === 'edited' ? { formId: 'publisher', controls: [] } : undefined);
    await installFormPackage({
        form: { formId: 'publisher', controls: [] },
        tables: [],
        models: [],
        images: [],
        preserveSeedInstances: true,
        instances: [{ instanceId: 'edited', controls: [] }, { instanceId: 'new', controls: [] }],
    }, {
        models, getInstance, saveInstance, replaceScope: vi.fn(), saveTemplate: vi.fn(),
        saveForm: vi.fn().mockResolvedValue('publisher'),
        images: { imagesFor: vi.fn(), deleteImage: vi.fn(), saveImage: vi.fn() },
    });
    expect(saveInstance).toHaveBeenCalledTimes(1);
    expect(saveInstance).toHaveBeenCalledWith({ formId: 'publisher', instanceId: 'new', controls: [] });
});

it('replaces the scope using the resolved form id and rejects reserved ids before writes', async () =>
{
    const installer = { models, saveForm: vi.fn().mockResolvedValue('generated'), replaceScope: vi.fn(), saveInstance: vi.fn(), saveTemplate: vi.fn(), images: { imagesFor: vi.fn(), deleteImage: vi.fn(), saveImage: vi.fn() } };
    const pkg = { form: { controls: [] } as FormDefinition, images: [], instances: [], tables: [], models: [] };
    await installFormPackage(pkg, installer);
    expect(installer.replaceScope).toHaveBeenCalledWith('generated', []);
    installer.saveForm.mockClear();
    await expect(installFormPackage({ ...pkg, form: { ...pkg.form, formId: '_global' } }, installer)).rejects.toThrow();
    expect(installer.saveForm).not.toHaveBeenCalled();
});

it('fills key-only bundled rows in definition order, preserving selected variants and row isolation', async () =>
{
    const saveInstance = vi.fn<(instance: FormInstance) => Promise<string>>();
    const installer = { models, saveForm: vi.fn().mockResolvedValue('id'), replaceScope: vi.fn(), saveInstance, saveTemplate: vi.fn(), images: { imagesFor: vi.fn(), deleteImage: vi.fn(), saveImage: vi.fn() } };
    const options = [{ value: 'small', label: 'Small' }];

    await installFormPackage({
        form: { formId: 'id', controls: [{ type: 'looper', param: 'rows', controls: [
            { type: 'dropdown', param: 'kind', dbOptions: { table: 'kind', valueParam: 'id', fill: true } },
            { type: 'dropdown', param: 'result', dbOptions: { table: 'result', valueParam: 'id', fill: true } },
        ] }] },
        images: [],
        models: [],
        tables: [
            { tableName: 'kind', schema: [], rows: [{ id: 'both', result: { hidden: false, value: '' }, variant: { hidden: true, value: '', controls: [] } }] },
            { tableName: 'result', schema: [], rows: [{ id: 'slide', variant: { hidden: false, value: '', controls: options } }] },
        ],
        instances: [{ fillLookupSelections: true, controls: [{ param: 'rows', value: [
            { controls: [{ param: 'kind', value: 'both' }, { param: 'result', value: 'slide' }, { param: 'variant', value: 'small' }] },
            { controls: [{ param: 'kind', value: 'both' }] },
        ] }] }],
    }, installer);

    const saved = saveInstance.mock.calls[0][0];
    expect(saved).not.toHaveProperty('fillLookupSelections');
    expect(saved.controls[0].value).toEqual([
        { controls: [
            { param: 'result', hidden: false, value: 'slide' },
            { param: 'variant', hidden: false, value: 'small', controls: options },
            { param: 'kind', value: 'both' },
        ] },
        { controls: [
            { param: 'result', hidden: false, value: '' },
            { param: 'variant', hidden: true, value: '', controls: [] },
            { param: 'kind', value: 'both' },
        ] },
    ]);
});
