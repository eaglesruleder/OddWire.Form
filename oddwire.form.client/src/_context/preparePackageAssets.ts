import { captureImage } from '../_components/controllist/controls/captureImage';
import type { CapturedImage, ControlDef } from '../_components/controllist/controls/controlTypes';
import { isCapturedImage } from '../_components/controllist/controls/controlTypes';
import { resolveModel } from '../_components/controllist/models/resolveModel';
import type { ModelMap, ModelPath } from '../_components/controllist/models/resolveModel';
import { MONSTER_TABLE } from '../mods/5etools/monsterTable';
import { normalizePackageAssetPath } from '../settings/FormManager/packageAssetPaths';
import type { BundledFormPackage, BundledImage } from '../settings/FormManager/formPackages';
import { FORM_DEFAULT_INSTANCE } from './FormImageContext';
import type { FormImageContextValue, StoredImage } from './FormImageContext';
import type { LookupTable } from './types';

type AssetStore = Pick<FormImageContextValue, 'saveImage'> & Partial<Pick<FormImageContextValue, 'getImage'>>;

export async function preparePackageAssets(
    pkg: BundledFormPackage,
    images: AssetStore,
    views: { models: ModelMap; localBase: Record<string, LookupTable>; publishedBase: Record<string, LookupTable> },
): Promise<{ pkg: BundledFormPackage; saveImages: () => Promise<void> }>
{
    const explicit = pkg.packageFormat === 2;
    if (!explicit && pkg.images.length === 0)
        return { pkg, saveImages: async () => undefined };

    const { form, instances, models, tables, published } = structuredClone(
        { form: pkg.form, instances: pkg.instances, models: pkg.models, tables: pkg.tables, published: pkg.published });
    const authoredModels = [...models, ...(published?.models ?? [])];
    const definitions = views.models;
    const assets = new Map(pkg.images.map(asset => [asset.path, asset]));
    const values = new Map(pkg.values?.map(value => [value.param, value]));
    const legacy = new Map(pkg.images.map(asset => [asset.param, asset]));
    const matched = new Set<string>();
    const captured = new Map<string, CapturedImage>();
    const pending: StoredImage[] = [];

    async function capture(asset: BundledImage, identity: string): Promise<CapturedImage>
    {
        const cached = captured.get(identity);
        if (cached)
            return cached;

        if (explicit && !isImageContent(asset))
            throw new Error(`Invalid ${asset.mime} content in "${identity}"`);
        const revision = await digest(asset.bytes);
        const id = `pkg-${await digest(new TextEncoder().encode(JSON.stringify([form.formId, identity, revision])))}`;
        const prior = await images.getImage?.(id);
        if (prior?.thumbnail)
        {
            const value = { id, thumbnail: prior.thumbnail };
            captured.set(identity, value);
            return value;
        }

        try
        {
            const data = await captureImage(new Blob([asset.bytes], { type: asset.mime }), asset.mime);
            if (!data.w || !data.h)
                throw new Error('Image has no dimensions');
            const value = { id, thumbnail: data.thumbnail };
            captured.set(identity, value);
            pending.push({ id, formId: form.formId, instanceId: FORM_DEFAULT_INSTANCE, param: asset.param, packagePath: identity, ...data });
            return value;
        }
        catch (error)
        {
            throw new Error(`Could not decode package image "${identity}"`, { cause: error });
        }
    }

    async function imageValue(value: unknown, location: string): Promise<unknown>
    {
        const url = typeof value === 'string' ? value : isCapturedImage(value) ? value.thumbnail : undefined;
        if (url && /^blob:/i.test(url.trimStart()))
            throw new Error(`${location}: temporary blob URLs cannot be installed from a package`);
        if (!record(value) || Object.keys(value).length !== 1 || !Object.hasOwn(value, 'src'))
            return value;
        try
        {
            if (typeof value.src !== 'string')
                throw new Error('Expected an image source path');
            const path = normalizePackageAssetPath(value.src);
            const asset = assets.get(path);
            if (!asset)
                throw new Error(`Missing image "${path}" under images/`);
            return await capture(asset, `images/${path}`);
        }
        catch (error)
        {
            throw new Error(`${location}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
    }

    async function resolveValue(control: ControlDef, value: unknown, location: string, path: ModelPath): Promise<unknown>
    {
        if (isImageControl(control))
            return imageValue(value, location);
        if (control.type === 'looper' && Array.isArray(value))
            for (const [index, row] of value.entries())
                await resolveInstance(control.controls, row, `${location}[${index + 1}]`, path);
        if (control.type === 'model' && record(value))
        {
            const resolved = resolveModel(control, definitions, path);
            if (resolved.controls)
                await resolveInstance(resolved.controls, value, location, resolved.path);
        }
        return value;
    }

    async function resolveInstance(controls: ControlDef[], row: unknown, location: string, path: ModelPath): Promise<void>
    {
        if (!record(row) || !Array.isArray(row.controls))
            return;
        const byParam = new Map(scopeControls(controls).map(control => [control.param, control]));
        for (const entry of row.controls)
        {
            if (!record(entry) || typeof entry.param !== 'string' || !Object.hasOwn(entry, 'value'))
                continue;
            const control = byParam.get(entry.param);
            if (control)
                entry.value = await resolveValue(control, entry.value, `${location}/${entry.param}`, path);
        }
    }

    function assign(control: ControlDef, value: unknown): void
    {
        (control as { value?: unknown }).value = value;
    }

    async function walkDefinitions(controls: ControlDef[], location: string, path: ModelPath): Promise<void>
    {
        for (const control of controls)
        {
            const key = `${location}/${control.param}`;
            if (explicit && Object.hasOwn(control, 'value'))
            {
                assign(control, await resolveValue(control, control.value, key, path));
            }
            else if (!explicit && control.type === 'image')
            {
                const asset = legacy.get(control.param);
                if (asset)
                    assign(control, await capture(asset, `images/${asset.path}`));
            }
            if (isLayout(control) || control.type === 'looper' || (explicit && control.type === 'model'))
                await walkDefinitions(control.controls ?? [], key, path);
        }
    }

    // Intent: apply defaults everywhere before resolving scopes that use package-owned model definitions.
    async function assignDefaults(controls: ControlDef[], location: string): Promise<void>
    {
        for (const control of controls)
        {
            const entry = values.get(control.param);
            if (entry)
            {
                if (entry.image ? !isImageControl(control) : !compatibleValue(control, entry.value))
                    throw new Error(`"${entry.path}" is incompatible with ${location}/${control.param} (${control.type})`);
                matched.add(entry.param);
                assign(control, entry.image ? await capture(entry.image, entry.path) : structuredClone(entry.value));
            }
            if (isLayout(control) || control.type === 'looper' || control.type === 'model')
                await assignDefaults(control.controls ?? [], `${location}/${control.param}`);
        }
    }

    if (explicit)
    {
        await assignDefaults(form.controls, 'form.json');
        for (const model of authoredModels)
            await assignDefaults(model.controls, `model ${model.modelId}`);
        for (const entry of values.values())
            if (!matched.has(entry.param))
                throw new Error(`"${entry.path}" does not match an authored control param`);
    }

    await walkDefinitions(form.controls, 'form.json', []);
    if (explicit)
    {
        for (const model of authoredModels)
            await walkDefinitions(model.controls, `model ${model.modelId}`, [model.modelId]);
        for (const [index, instance] of instances.entries())
            await resolveInstance(form.controls, instance, `seed instance ${instance.instanceId ?? index + 1}`, []);
        await resolveTables(tables, views.localBase);
        await resolveTables(published?.tables ?? [], views.publishedBase, true);

    }

    async function resolveTables(own: LookupTable[], bases: Record<string, LookupTable>, shared = false): Promise<void>
    {
        for (const table of own)
        {
            const columns = new Map<string, ControlDef>();
            if ((shared || table.mergeMode === 'overlay') && Object.hasOwn(bases, table.tableName))
                for (const column of bases[table.tableName].schema)
                    columns.set(column.param, column);
            for (const column of table.schema)
                columns.set(column.param, column);
            if (table.tableName === MONSTER_TABLE)
                columns.set('image', { type: 'image', param: 'image' });
            for (const [index, row] of table.rows.entries())
                for (const [param, value] of Object.entries(row))
                {
                    const column = columns.get(param);
                    if (!column)
                        continue;
                    const location = `db/${table.tableName}${shared ? '.global' : ''}.json row ${index + 1}/${param}`;
                    if (record(value) && Object.hasOwn(value, 'value'))
                        value.value = await resolveValue(column, value.value, location, []);
                    else
                        row[param] = await resolveValue(column, value, location, []);
                }
        }
    }

    return {
        pkg: { ...pkg, form, models, tables, instances, published },
        saveImages: async () => { for (const record of pending) await images.saveImage(record); },
    };
}

function compatibleValue(control: ControlDef, value: unknown): boolean
{
    if (control.type === 'calc' || isLayout(control))
        return false;
    if (value === null)
        return true;
    if (isImageControl(control))
        return typeof value === 'string' || isCapturedImage(value) || (record(value) && Object.keys(value).length === 1 && typeof value.src === 'string');
    if (control.type === 'checkbox')
        return typeof value === 'boolean';
    if (control.type === 'looper')
        return Array.isArray(value) && value.every(isInstance);
    if (control.type === 'model')
        return isInstance(value);
    return typeof value === 'string' || (control.type === 'text' && typeof value === 'number');
}

function isInstance(value: unknown): boolean
{
    return record(value) && Array.isArray(value.controls)
        && value.controls.every(entry => record(entry) && typeof entry.param === 'string' && entry.param.length > 0);
}

function record(value: unknown): value is Record<string, unknown>
{
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLayout(control: ControlDef): control is Extract<ControlDef, { type: 'tab' | 'popup' | 'collapsible' | 'layoutColumn' }>
{
    return control.type === 'tab' || control.type === 'popup' || control.type === 'collapsible' || control.type === 'layoutColumn';
}

function isImageControl(control: ControlDef): control is Extract<ControlDef, { type: 'image' | 'signature' }>
{
    return control.type === 'image' || control.type === 'signature';
}

function scopeControls(controls: ControlDef[]): ControlDef[]
{
    return controls.flatMap(control => isLayout(control) ? scopeControls(control.controls) : [control]);
}

async function digest(bytes: BufferSource): Promise<string>
{
    const result = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}

function isImageContent(asset: BundledImage): boolean
{
    const bytes = new Uint8Array(asset.bytes);
    const signature = asset.mime === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
    return signature.every((byte, index) => bytes[index] === byte);
}
