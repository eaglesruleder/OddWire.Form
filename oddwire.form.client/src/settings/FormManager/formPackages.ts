import JSZip from 'jszip';
import { isSafeLookupKey } from '../../_context/lookupKeys';

import type { FormDefinition, FormInstance, LookupTable, PdfTemplateRecord } from '../../_context';

export type BundledFormPackage = {
    form: FormDefinition;
    template?: Omit<PdfTemplateRecord, 'formId'>;
    images: BundledImage[];
    instances: BundledFormInstance[];
    tables: LookupTable[];
    };

export type BundledFormInstance = FormInstance & { fillLookupSelections?: boolean };

// Intent: a package image maps to a control by filename stem; images/logo.png installs as the default of the 'logo' control
export type BundledImage = { param: string; fileName: string; mime: string; blob: Blob };

export async function loadFormPackage(url: string): Promise<BundledFormPackage>
{
    const zip = await JSZip.loadAsync(await (await fetch(url)).arrayBuffer());
    const formEntry = zip.file('form.json');

    if (!formEntry)
        throw new Error('Package missing form.json');

    const form = JSON.parse(await formEntry.async('string')) as FormDefinition;
    const templateEntry = pdfTemplateEntry(zip);

    return {
        form,
        template: templateEntry
            ?   {
                    fileName: fileName(templateEntry.name),
                    type: contentType(templateEntry.name),
                    blob: await templateEntry.async('blob'),
                    }
            :   undefined,
        images: await imageEntries(zip),
        instances: await instanceEntries(zip, form.formId),
        tables: await lookupEntries(zip)
        };
}

async function lookupEntries(zip: JSZip): Promise<LookupTable[]>
{
    const entries = Object.values(zip.files).filter(entry =>
        !entry.dir && /^db\/[^/]*\.json$/i.test(normalisePath(entry.name)));
    const names = new Set<string>();
    const tables: LookupTable[] = [];

    for (const entry of entries)
    {
        const tableName = fileName(entry.name).replace(/\.json$/i, '');
        try
        {
            if (!isSafeLookupKey(tableName) || names.has(tableName))
                throw new Error('invalid or duplicate table name');

            const value: unknown = JSON.parse(await entry.async('string'));
            if (!isRecord(value) || !Array.isArray(value.schema) || !Array.isArray(value.rows)
                || !value.schema.every((item: unknown) => isRecord(item)
                    && typeof item.type === 'string' && item.type.trim().length > 0
                    && typeof item.param === 'string' && item.param.trim().length > 0)
                || !value.rows.every(isRecord))
                throw new Error('expected schema and rows arrays with valid entries');

            names.add(tableName);
            tables.push({ ...value, tableName } as LookupTable);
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

async function imageEntries(zip: JSZip): Promise<BundledImage[]>
{
    const entries = Object.values(zip.files)
        .filter(entry => !entry.dir && normalisePath(entry.name).startsWith('images/'));

    return Promise.all(entries.map(async entry => (
        {param: paramOf(entry.name)
        ,fileName: fileName(entry.name)
        ,mime: contentType(entry.name)
        ,blob: await entry.async('blob')
        })));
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
