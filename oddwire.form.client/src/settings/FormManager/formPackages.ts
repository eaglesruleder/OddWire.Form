import JSZip from 'jszip';
import { isSafeLookupKey } from '../../_context/lookupKeys';
import { validateLookupIdentity } from '../../_context/lookupOverlay';
import { validateModel } from '../../_components/controllist/models/resolveModel';
import type { ModelDefinition } from '../../_components/controllist/models/resolveModel';
import { validateModelRowMigration } from '../../_context/migrateModelRows';
import type { PackageResources } from '../../_context/PackageResourceStore';
import { reportResourceDiagnostic } from '../../_context/resourceLayers';
import { packageModNames } from './packageMods';
import type { PackageModRequests } from './packageMods';
import { checkPackageAssetNames, normalizePackageAssetPath, packageAssetRoot, packageImageMime } from './packageAssetPaths';

import type { FormDefinition, FormInstance, LookupTable, PdfTemplateRecord } from '../../_context';

export type BundledFormPackage = {
    form: FormDefinition;
    template?: Omit<PdfTemplateRecord, 'formId'>;
    images: BundledImage[];
    values?: BundledValue[];
    packageFormat?: 2;
    instances: BundledFormInstance[];
    tables: LookupTable[];
    models: ModelDefinition[];
    published?: PackageResources;
    preserveSeedInstances?: boolean;
    mods?: PackageModRequests;
    };

export type BundledFormInstance = FormInstance & { fillLookupSelections?: boolean };

export type BundledImage = { path: string; param: string; mime: string; bytes: ArrayBuffer };
export type BundledValue = { param: string; path: string; value: unknown; image?: BundledImage };

export async function loadFormPackage(url: string): Promise<BundledFormPackage>
{
    const response = await fetch(url);
    if (response.ok === false)
        throw new Error(`Could not download the form package (${response.status})`);

    const bytes = await response.arrayBuffer();
    checkPackageAssetNames(bytes);
    const zip = await JSZip.loadAsync(bytes);
    const formEntry = zip.file('form.json');

    if (!formEntry)
        throw new Error('Package missing form.json');

    const form = JSON.parse(await formEntry.async('string')) as FormDefinition;
    const manifestEntry = zip.file('manifest.json');
    let preserveSeedInstances = false;
    let packageFormat: 2 | undefined;
    if (manifestEntry)
    {
        const manifest: unknown = JSON.parse(await manifestEntry.async('string'));
        if (isRecord(manifest) && manifest.packageFormat !== undefined)
        {
            if (manifest.packageFormat !== 2)
                throw new Error('Unsupported manifest packageFormat; expected 2 or an unmarked legacy package');
            packageFormat = 2;
        }
        preserveSeedInstances = isRecord(manifest) && manifest.preserveSeedInstances === true;
        if (isRecord(manifest) && manifest.modelRowMigration !== undefined)
        {
            validateModelRowMigration(manifest.modelRowMigration, form.version);
            form.modelRowMigration = manifest.modelRowMigration;
        }
    }
    const templateEntry = pdfTemplateEntry(zip);
    const tables = await lookupEntries(zip);
    const models = await modelEntries(zip);

    return {
        form,
        template: templateEntry
            ?   {
                    fileName: fileName(templateEntry.name),
                    type: contentType(templateEntry.name),
                    blob: await templateEntry.async('blob'),
                    }
            :   undefined,
        ...await packageAssets(zip, packageFormat),
        packageFormat,
        instances: await instanceEntries(zip, form.formId),
        tables: tables.local,
        models: models.local,
        published: { tables: tables.shared, models: models.shared },
        preserveSeedInstances,
        mods: await modRequests(zip),
        };
}

async function modRequests(zip: JSZip): Promise<PackageModRequests>
{
    const requests: PackageModRequests = {};
    for (const name of packageModNames)
    {
        const entry = zip.file(`${name}.json`);
        if (!entry)
            continue;
        try
        {
            requests[name] = JSON.parse(await entry.async('string'));
        }
        catch (error)
        {
            throw new Error(`Invalid ${name}.json: ${error instanceof Error ? error.message : 'invalid data'}`, { cause: error });
        }
    }
    return requests;
}

type ResourceEntries<T> = { local: T[]; shared: T[] };

function resourceFile(entry: JSZip.JSZipObject, folder: 'db' | 'models'): { name: string; shared: boolean } | undefined
{
    const path = normalisePath(entry.name);
    if (entry.dir || !path.startsWith(`${folder}/`) || path.slice(folder.length + 1).includes('/') || !/\.json$/i.test(path))
        return;
    normalizePackageAssetPath(entry.unsafeOriginalName ?? entry.name);
    const suffix = /\.global\.json$/i.test(path) ? '.global.json' : '.json';
    return { name: path.slice(folder.length + 1, -suffix.length), shared: suffix === '.global.json' };
}

async function modelEntries(zip: JSZip): Promise<ResourceEntries<ModelDefinition>>
{
    const models: ResourceEntries<ModelDefinition> = { local: [], shared: [] };
    const seen = new Set<string>();
    for (const entry of Object.values(zip.files))
    {
        const file = resourceFile(entry, 'models');
        if (!file)
            continue;

        try
        {
            const model: unknown = JSON.parse(await entry.async('string'));
            validateModel(model);
            if (file.shared && model.global === false)
                throw new Error('A .global.json model cannot declare global: false');
            const shared = file.shared || model.global === true;
            if (!file.shared && model.global === true)
                reportResourceDiagnostic(`Model "${model.modelId}" uses legacy global: true. Rename ${entry.name} to .global.json and remove the flag.`);
            const identity = `${shared ? 'global' : 'local'}:${model.modelId}`;
            if (seen.has(identity))
                throw new Error(`Duplicate model "${model.modelId}" in package scope`);
            seen.add(identity);
            const definition = { modelId: model.modelId, controls: model.controls, ...(model.label !== undefined ? { label: model.label } : {}) };
            (shared ? models.shared : models.local).push(definition);
        }
        catch (error)
        {
            throw new Error(`Invalid model entry ${entry.name}: ${error instanceof Error ? error.message : 'invalid data'}`, { cause: error });
        }
    }
    return models;
}

async function lookupEntries(zip: JSZip): Promise<ResourceEntries<LookupTable>>
{
    const names = new Set<string>();
    const tables: ResourceEntries<LookupTable> = { local: [], shared: [] };

    for (const entry of Object.values(zip.files))
    {
        const file = resourceFile(entry, 'db');
        if (!file)
            continue;
        const { name: tableName, shared } = file;
        const identity = `${shared ? 'global' : 'local'}:${tableName}`;
        try
        {
            if (!isSafeLookupKey(tableName) || names.has(identity))
                throw new Error('invalid or duplicate table name');

            const value: unknown = JSON.parse(await entry.async('string'));
            if (!isRecord(value))
                throw new Error('expected a table object');
            if (Object.hasOwn(value, 'global'))
                throw new Error('Use the filename, not a global flag, to publish a table');
            if (shared && (!isSafeLookupKey(value.primaryKey) || (value.mergeMode !== undefined && value.mergeMode !== 'overlay')))
                throw new Error('Published tables require an explicit primaryKey and overlay merge semantics');
            const schema = (shared || value.mergeMode === 'overlay') && value.schema === undefined ? [] : value.schema;
            if (!Array.isArray(schema) || !Array.isArray(value.rows)
                || !schema.every((item: unknown) => isRecord(item)
                    && typeof item.type === 'string' && item.type.trim().length > 0 && item.type !== 'model'
                    && typeof item.param === 'string' && item.param.trim().length > 0)
                || !value.rows.every(isRecord))
                throw new Error('expected schema and rows arrays with valid entries');

            const table = { ...value, tableName, schema } as LookupTable;
            validateLookupIdentity(table);
            names.add(identity);
            (shared ? tables.shared : tables.local).push(table);
        }
        catch (error)
        {
            throw new Error(`Invalid lookup entry ${entry.name}: ${error instanceof Error ? error.message : 'invalid data'}`, { cause: error });
        }
    }
    return tables;
}

function isRecord(value: unknown): value is Record<string, unknown>
{
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pdfTemplateEntry(zip: JSZip): JSZip.JSZipObject | undefined
{
    return Object.values(zip.files)
        .find(entry => !entry.dir && normalisePath(entry.name).startsWith('export/pdf/'));
}

async function packageAssets(zip: JSZip, format?: 2): Promise<{ images: BundledImage[]; values: BundledValue[] }>
{
    const images: BundledImage[] = [];
    const values: BundledValue[] = [];
    const paths = new Set<string>();
    const params = new Set<string>();
    for (const entry of Object.values(zip.files))
    {
        if (entry.dir)
            continue;
        const original = entry.unsafeOriginalName ?? entry.name;
        const root = packageAssetRoot(entry.name) ?? packageAssetRoot(original);
        if (!root)
            continue;
        const path = normalizePackageAssetPath(original);
        if (!path.startsWith(`${root}/`) || paths.has(path))
            throw new Error(`Invalid or duplicate package asset "${path}"`);
        paths.add(path);
        const relative = path.slice(root.length + 1);
        const param = paramOf(relative);
        const mime = packageImageMime(path);
        if (root === 'images')
        {
            if (format === 2 && !mime)
                throw new Error(`Unsupported image type: ${path}`);
            images.push({ path: relative, param, mime: mime ?? contentType(path), bytes: await entry.async('arraybuffer') });
            continue;
        }
        if (format !== 2)
            throw new Error(`${path} requires manifest packageFormat 2`);
        if (relative.includes('/') || !isSafeLookupKey(param) || params.has(param))
            throw new Error(`Invalid or duplicate package value param in "${path}"`);
        params.add(param);
        try
        {
            if (mime)
                values.push({ path, param, value: undefined, image: { path, param, mime, bytes: await entry.async('arraybuffer') } });
            else if (/\.txt$/i.test(path))
                values.push({ path, param, value: await entry.async('string') });
            else if (/\.json$/i.test(path))
                values.push({ path, param, value: JSON.parse((await entry.async('string')).replace(/^\uFEFF/, '')) });
            else
                throw new Error('Expected PNG, JPEG, TXT or JSON');
        }
        catch (error)
        {
            throw new Error(`Invalid package value "${path}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
    }
    return { images, values };
}

async function instanceEntries(zip: JSZip, formId: string): Promise<BundledFormInstance[]>
{
    const rootEntry = zip.file('instances.json');
    const entries = Object.values(zip.files)
        .filter(entry => !entry.dir && normalisePath(entry.name).startsWith('instances/') && entry.name.toLowerCase().endsWith('.json'));

    const groups = await Promise.all(
        [...(rootEntry ? [rootEntry] : []), ...entries]
            .map(async entry => normaliseInstances(JSON.parse(await entry.async('string')), formId, entry.name))
        );

    return groups.flat();
}

function normaliseInstances(value: unknown, formId: string, path: string): BundledFormInstance[]
{
    const values = Array.isArray(value) ? value : [value];

    return values.map((instance, index) =>
    {
        const body = instance as BundledFormInstance;

        return {
            ...body,
            formId,
            instanceId: body.instanceId ?? stableInstanceId(formId, path, index),
            controls: Array.isArray(body.controls) ? body.controls : []
        };
    });
}

function stableInstanceId(formId: string, path: string, index: number): string
{
    const stem = fileName(path)
        .replace(/\.json$/i, '')
        .replace(/[^\w.-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        || 'instance';

    return `seed-${formId}-${stem}-${index + 1}`;
}

// Intent: control param is the image filename without its extension (images/logo.png -> 'logo')
function paramOf(path: string): string
{
    return fileName(path).replace(/\.[^.]+$/, '');
}

function fileName(path: string): string
{
    const normalised = normalisePath(path);

    return normalised.split('/').pop() ?? normalised;
}

function contentType(path: string): string
{
    const lower = path.toLowerCase();

    if (lower.endsWith('.pdf'))
        return 'application/pdf';

    if (lower.endsWith('.png'))
        return 'image/png';

    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
        return 'image/jpeg';

    return 'application/octet-stream';
}

function normalisePath(path: string): string
{
    return path.replaceAll('\\', '/');
}
