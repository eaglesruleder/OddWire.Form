import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ControlImage } from '../_components/controllist/controls/ControlImage';
import type { CapturedImage } from '../_components/controllist/controls/controlTypes';
import { loadFormPackage } from '../settings/FormManager/formPackages';
import { FormPdfExporter } from '../export/FormPdfExporter';
import { PdfWriter } from '../export/PdfWriter';
import { rasterizeToPng } from '../export/rasterizeImage';
import { formImageStore } from './formImageStore';
import { FormImageContext } from './formImages';
import { installFormPackage } from './installFormPackage';
import { InstanceEntity } from './InstanceEntity';
import { ModelStore } from './ModelContext';
import { PackageResourceStore } from './PackageResourceStore';
import type { FormDefinition, FormInstance } from './types';
import { __resetLocalforage } from '../../__mocks__/localforage';

vi.mock('localforage');
vi.mock('../export/rasterizeImage', () => ({ rasterizeToPng: vi.fn() }));

const source = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 11]);
const thumbnail = 'data:image/png;base64,dGh1bWI=';
const imageRef = { src: 'npcs/token.png' };
const dimensions: [number, number][] = [];

beforeEach(() =>
{
    __resetLocalforage();
    dimensions.length = 0;
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('Image', class {
        naturalWidth = 1024;
        naturalHeight = 512;
        onload?: () => void;
        set src(_url: string) { queueMicrotask(() => this.onload?.()); }
    });
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue('blob:full-image');
        static revokeObjectURL = vi.fn();
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
        dimensions.push([this.width, this.height]);
        return thumbnail;
    });
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function packageFixture(files: Record<string, string | Uint8Array>, form: unknown, explicit = true)
{
    const zip = new JSZip();
    zip.file('form.json', JSON.stringify(form));
    if (explicit)
        zip.file('manifest.json', '{"packageFormat":2}');
    for (const [path, value] of Object.entries(files))
        zip.file(path, value);
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => bytes })));
    return loadFormPackage('fixture.zip');
}

const setup = () => ({
    models: new ModelStore(new PackageResourceStore()),
    lookup: { listTables: () => [], deleteScope: vi.fn() },
    saveForm: vi.fn(async (form: FormDefinition) => form.formId),
    saveInstance: vi.fn<(instance: FormInstance) => Promise<string>>().mockResolvedValue('instance'),
    saveTemplate: vi.fn(),
    images: formImageStore,
});

function blobBytes(blob: Blob): Promise<ArrayBuffer>
{
    return new Promise((resolve, reject) =>
    {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
    });
}

it('installs one full source per asset and resolves typed references in defaults, models, DB rows and seed instances', async () =>
{
    const pkg = await packageFixture({
        'images/npcs/token.png': source,
        'images/monsters/token.png': Uint8Array.from([...source, 1]),
        'images/inactive.png': source,
        'values/title.txt': '  hello\n',
        'values/check.json': 'false',
        'values/score.json': '0',
        'values/comment.json': 'null',
        'values/logo.png': source,
        'values/rows.json': JSON.stringify([{ controls: [{ param: 'portrait', value: imageRef }] }]),
        'models/shared.global.json': JSON.stringify({ modelId: 'shared', controls: [{ type: 'image', param: 'photo', value: imageRef }] }),
        'db/Monster.global.json': JSON.stringify({ primaryKey: 'monster', mergeMode: 'overlay', rows: [{ monster: 'sample', image: { value: imageRef, hidden: false }, other: imageRef }] }),
        'db/Portraits.json': JSON.stringify({ primaryKey: 'id', mergeMode: 'overlay', rows: [{ id: 'demo', displayPortrait: imageRef }] }),
        'instances/seed.json': JSON.stringify({ controls: [{ param: 'details', value: { controls: [{ param: 'photo', value: { src: 'monsters/token.png' } }] } }] }),
    }, { formId: 'sample', controls: [
        { type: 'text', param: 'title', hidden: true, value: 'replaced' },
        { type: 'checkbox', param: 'check', value: true },
        { type: 'text', param: 'score', value: 1 },
        { type: 'textarea', param: 'comment', value: 'previous' },
        { type: 'image', param: 'logo' },
        { type: 'image', param: 'inactive', value: 'https://example.invalid/image' },
        { type: 'looper', param: 'rows', controls: [{ type: 'image', param: 'portrait' }] },
        { type: 'model', param: 'details', src: 'shared' },
    ] });
    const base = setup();
    const installer = { ...base, lookup: { ...base.lookup, listTables: () => [{
        tableName: 'Portraits', schema: [{ type: 'image' as const, param: 'displayPortrait' }], rows: [],
    }] } };
    await installFormPackage(pkg, installer);
    const stored = installer.saveForm.mock.calls[0][0].controls;
    expect(stored.slice(0, 4)).toMatchObject([{ value: '  hello\n', hidden: true }, { value: false }, { value: 0 }, { value: null }]);
    expect(stored[5].value).toBe('https://example.invalid/image');
    expect(stored[7]).toMatchObject({ src: 'shared' });
    const sharedValue = installer.models.get().shared.controls[0].value as CapturedImage;
    const snapshot = installer.models.resources.read().sample;
    const row = snapshot.published.tables[0].rows[0];
    expect(row).toMatchObject({ image: { value: sharedValue, hidden: false }, other: imageRef });
    expect(snapshot.local!.tables[0].rows[0].displayPortrait).toEqual(sharedValue);
    expect(stored[6].value).toEqual([{ controls: [{ param: 'portrait', value: sharedValue }] }]);
    const seed = installer.saveInstance.mock.calls[0][0];
    const nested = seed.controls[0].value as FormInstance;
    expect(nested.controls[0].value).not.toEqual(sharedValue);
    expect(pkg.published!.models[0].controls[0].value).toEqual(imageRef);

    const blobs = await formImageStore.imagesFor({ formId: 'sample' });
    expect(blobs).toHaveLength(3);
    const full = await formImageStore.getImage(sharedValue.id);
    expect(full).toMatchObject({ w: 1024, h: 512, instanceId: '_default', packagePath: 'images/npcs/token.png' });
    expect(new Uint8Array(await blobBytes(full!.blob))).toEqual(source);
    expect(dimensions).toEqual([[256, 128], [256, 128], [256, 128]]);

    await installFormPackage(pkg, installer);
    expect((await formImageStore.imagesFor({ formId: 'sample' }))).toHaveLength(3);
    expect(installer.models.get().shared.controls[0].value).toEqual(sharedValue);
    expect(dimensions).toHaveLength(3);

    const changed = { ...pkg, images: pkg.images.map(asset => asset.path === 'npcs/token.png'
        ? { ...asset, bytes: Uint8Array.from([...source, 2]).buffer } : asset) };
    await installFormPackage(changed, installer);
    expect(installer.models.get().shared.controls[0].value).not.toEqual(sharedValue);
    expect(await formImageStore.getImage(sharedValue.id)).toBeDefined();

    const clear = vi.fn();
    const picture = <FormImageContext.Provider value={formImageStore}>
        <ControlImage formId="other" instanceId="instance" param="portrait" label="Portrait" value={sharedValue} onChange={clear} />
    </FormImageContext.Provider>;
    const zoom = render(picture);
    fireEvent.click(screen.getByRole('button', { name: 'Open full image Portrait' }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(URL.createObjectURL).toHaveBeenLastCalledWith(full?.blob);
    zoom.unmount();
    render(picture);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(clear).toHaveBeenCalledWith('', 'portrait'));
    expect(await formImageStore.getImage(sharedValue.id)).toBeDefined();

    const pixel = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z1kAAAAASUVORK5CYII=', 'base64'));
    vi.mocked(rasterizeToPng).mockResolvedValue(pixel);
    const draw = vi.spyOn(PdfWriter.prototype, 'drawImage');
    const exporter = new FormPdfExporter({
        formId: 'other',
        controls: [{ type: 'image', param: 'image', value: sharedValue, pdf: { '1': [{ x: 10, y: 10, w: 50, h: 50 }] } }],
    }, new InstanceEntity({ controls: [] }), undefined, formImageStore);
    const pdf = await exporter.export();
    expect(pdf.size).toBeGreaterThan(0);
    expect(rasterizeToPng).toHaveBeenCalledWith(full?.blob, { w: 104, h: 104 });
    expect(draw).toHaveBeenCalledOnce();
});

it('installs the rebuilt Resume package with its three source assets', async () =>
{
    const file = await readFile('src/_context/data/forms/resume.zip');
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => Uint8Array.from(file).buffer })));
    const pkg = await loadFormPackage('resume.zip');
    const installer = setup();
    await installFormPackage(pkg, installer);
    const images = await formImageStore.imagesFor({ formId: pkg.form.formId });
    expect(images.map(record => record.packagePath).sort()).toEqual(['values/factronics.jpg', 'values/powery.jpg', 'values/profile.png']);
    for (const record of images)
    {
        const expected = pkg.values?.find(value => value.path === record.packagePath)?.image?.bytes;
        expect(Buffer.from(await blobBytes(record.blob)).equals(Buffer.from(expected!))).toBe(true);
    }
});

it('blocks missing references and incompatible defaults before writes and retains legacy implicit images', async () =>
{
    const installer = setup();
    const form = { formId: 'legacy', controls: [{ type: 'image', param: 'logo' }, { type: 'text', param: 'title' }] };
    const missing = await packageFixture({ 'values/logo.json': '{"src":"../token.png"}' }, form);
    await expect(installFormPackage(missing, installer)).rejects.toThrow(/form\.json\/logo.*Invalid package asset path/);
    const incompatible = await packageFixture({ 'values/title.png': source }, form);
    await expect(installFormPackage(incompatible, installer)).rejects.toThrow('incompatible');
    const invalid = await packageFixture({ 'values/logo.png': 'not an image' }, form);
    await expect(installFormPackage(invalid, installer)).rejects.toThrow('Invalid image/png content');
    const unmatched = await packageFixture({ 'values/unknown.txt': 'text' }, form);
    await expect(installFormPackage(unmatched, installer)).rejects.toThrow('does not match');
    const temporary = await packageFixture({ 'values/logo.txt': 'blob:temporary' }, form);
    await expect(installFormPackage(temporary, installer)).rejects.toThrow('temporary blob URLs');
    expect(await formImageStore.imagesFor({})).toHaveLength(0);
    expect(installer.saveForm).not.toHaveBeenCalled();

    await installFormPackage(await packageFixture({ 'images/logo.png': source }, form, false), installer);
    expect(installer.saveForm.mock.calls[0][0].controls[0].value).toMatchObject({ thumbnail });
});
