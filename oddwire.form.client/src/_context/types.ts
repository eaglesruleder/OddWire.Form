import type { ControlDef } from '../_components/controllist';
import type { ModelRowMigration } from './migrateModelRows';

export type ParamList = string | string[];
export type DisplayParam = string | null;
export type ProjectionValue = {
    label: string;
    value: unknown;
    };
export type ProjectionRecord = Record<string, ProjectionValue | unknown>;

export type FormDefinition = {
    formId: string;
    label?: string;
    version?: string;
    readonly?: boolean;
    export?: FormExportDefinition;
    displayParam?: DisplayParam[];
    thumbnailParam?: string;          // param of an image/signature control whose thumbnail shows in the instance list
    groupParam?: ParamList;
    filterParam?: string[];
    orderParam?: ParamList;
    dateModified?: string;
    controls: ControlDef[];
    modelRowMigration?: ModelRowMigration;
    };

export type FormExportDefinition = {
    json?: boolean;
    api?: string | boolean | {
        url?: string;
        };
    pdf?: boolean | {
        enabled?: boolean;
        };
    url?: string;
    };

export type ControlInstance = {
    param: string;
    [key: string]: unknown;
    };

export type FormInstance = {
    formId?: string;
    instanceId?: string;
    dateModified?: string;
    controls: ControlInstance[];
    };

export type FormIndexEntry = {
    formId: string;
    label?: string;
    version?: string;
    readonly?: boolean;
    displayParam?: DisplayParam[];
    thumbnailParam?: string;
    thumbnailDefault?: unknown;      // form's default value for thumbnailParam — one shared copy the landing falls back to
    groupParam?: ParamList;
    filterParam?: string[];
    orderParam?: ParamList;
    projectionLabels?: Record<string, string>;
    projectionDefaults?: Record<string, unknown>;   // form's default values for projected params — shown until a sheet stores its own
    dateModified?: string;
    };

export type InstanceIndexEntry = {
    instanceId: string;
    formId?: string;
    dateModified?: string;
    display: ProjectionRecord;
    thumbnail?: unknown;             // raw value of the form's thumbnailParam (captured object or URL string)
    group?: ProjectionRecord;
    filter?: ProjectionRecord;
    order?: ProjectionRecord;
    };

// Intent: '_global' is the reserved scope key holding shared tables; real formIds hold form-local overrides
export const GLOBAL_SCOPE = '_global';
export const COLLABORATIVE_SCOPE = '_collaborative';

export type LookupTable = {
    tableName: string;
    primaryKey?: string;
    mergeMode?: 'replace' | 'overlay';
    lastUpdated?: string;
    schema: ControlDef[];
    rows: Record<string, unknown>[];
    };

// Intent: scope → tableName → table; get(formId) merges db[_global] under db[formId]
export type LookupDatabase = Record<string, Record<string, LookupTable>>;
