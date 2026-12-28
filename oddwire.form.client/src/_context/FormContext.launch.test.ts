import { beforeEach, expect, it, vi } from 'vitest';
import { __resetLocalforage } from '../../__mocks__/localforage';
import { loadFormPackage } from '../settings/FormManager/formPackages';
import { formStore } from './FormContext';

vi.mock('localforage');
vi.mock('../settings/FormManager/formPackages', () => ({ loadFormPackage: vi.fn() }));

const load = vi.mocked(loadFormPackage);
const downloads = (failures: (url: string) => boolean) => load.mockImplementation(async url =>
{
    if (failures(url))
        throw new TypeError('Failed to fetch');
    return { form: { formId: url, controls: [] }, tables: [], models: [], images: [], instances: [], published: { tables: [], models: [] } } as unknown as Awaited<ReturnType<typeof loadFormPackage>>;
});
const relaunch = async () =>
{
    formStore.initialised = false;
    load.mockClear();
    await formStore.initialise();
};

beforeEach(() =>
{
    __resetLocalforage();
    formStore.index = [];
    formStore.pendingDefaults = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

it('opens with the other starter forms when one fails, then installs only the missing one next launch', async () =>
{
    downloads(url => url.includes('about'));
    await relaunch();
    expect(formStore.initialised).toBe(true);
    expect(formStore.list()).toHaveLength(5);
    expect(formStore.pendingDefaults).toEqual(['about']);

    downloads(() => false);
    await relaunch();
    expect(load).toHaveBeenCalledTimes(1);
    expect(formStore.list()).toHaveLength(6);
    expect(formStore.pendingDefaults).toEqual([]);
});

it('recovers from a single dropped download without waiting for a relaunch', async () =>
{
    let dropped = false;
    downloads(url => !dropped && url.includes('resume') && (dropped = true));
    await relaunch();
    expect(formStore.list()).toHaveLength(6);
    expect(formStore.pendingDefaults).toEqual([]);
});

it('does not bring back a starter form the user deleted', async () =>
{
    downloads(() => false);
    await relaunch();
    await formStore.deleteForm(formStore.list()[0].formId);
    await relaunch();
    expect(load).not.toHaveBeenCalled();
    expect(formStore.list()).toHaveLength(5);
});
