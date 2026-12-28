import localforage from 'localforage';

import type { FormImageContextValue, StoredImage } from './formImages';

const storage = localforage.createInstance({ name: 'oddwire.form', storeName: 'formImages' });

class FormImageStore implements FormImageContextValue
{
    initialised = false;

    // Intent: session-scoped object-URL cache — resolve once, reuse across renders/popups, revoke centrally on delete
    private readonly urlCache = new Map<string, string>();

    async initialise()
    {
        this.initialised = true;
    }

    saveImage = async (record: StoredImage): Promise<void> =>
    {
        await storage.setItem(record.id, record);
        this.revoke(record.id);
    };

    getImage = async (id: string): Promise<StoredImage | undefined> =>
        await storage.getItem<StoredImage>(id) ?? undefined;

    deleteImage = async (id: string): Promise<void> =>
    {
        this.revoke(id);
        await storage.removeItem(id);
    };

    imagesFor = async (match: { formId?: string; instanceId?: string }): Promise<StoredImage[]> =>
    {
        const out: StoredImage[] = [];

        await storage.iterate<StoredImage, void>(record =>
        {
            if ((match.formId === undefined     || record.formId === match.formId)
            &&  (match.instanceId === undefined || record.instanceId === match.instanceId)
                )
                out.push(record);
        });

        return out;
    };

    getObjectUrl = async (id: string): Promise<string | undefined> =>
    {
        const cached = this.urlCache.get(id);
        if (cached)
            return cached;

        const record = await this.getImage(id);
        if (!record)
            return undefined;

        const url = URL.createObjectURL(record.blob);
        this.urlCache.set(id, url);
        return url;
    };

    revoke = (id: string): void =>
    {
        const url = this.urlCache.get(id);
        if (url)
        {
            URL.revokeObjectURL(url);
            this.urlCache.delete(id);
        }
    };
}

export const formImageStore = new FormImageStore();
