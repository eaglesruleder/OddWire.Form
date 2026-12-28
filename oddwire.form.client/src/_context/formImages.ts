import { createContext } from 'react';

// Intent: package blobs can outlive their original form because saved instances and published models can still refer to them.
export const FORM_DEFAULT_INSTANCE = '_default';

// Intent: the full-res captured image is owned here as a Blob; the instance value carries only { id, thumbnail }.
// Metadata rides in the record (not a separate manifest) so imagesFor()/orphan sweeps are one iterate(), no index drift.
export type StoredImage = {
    id: string;
    formId: string;
    instanceId: string;
    param: string;
    occurrence?: string;
    packagePath?: string;
    thumbnail?: string;
    mime: string;
    w: number;
    h: number;
    blob: Blob;
    };

export type FormImageContextValue = {
    saveImage: (record: StoredImage) => Promise<void>;
    getImage: (id: string) => Promise<StoredImage | undefined>;
    deleteImage: (id: string) => Promise<void>;
    imagesFor: (match: { formId?: string; instanceId?: string }) => Promise<StoredImage[]>;
    getObjectUrl: (id: string) => Promise<string | undefined>;
    revoke: (id: string) => void;
    };

// Intent: what a form gets when its host keeps no images - captured values still show their thumbnail, but nothing new can be stored
export const noFormImages: FormImageContextValue =
    {saveImage: async () => { throw new Error('This form has nowhere to store images'); }
    ,getImage: async () => undefined
    ,deleteImage: async () => undefined
    ,imagesFor: async () => []
    ,getObjectUrl: async () => undefined
    ,revoke: () => undefined
    };

export const FormImageContext = createContext<FormImageContextValue>(noFormImages);
