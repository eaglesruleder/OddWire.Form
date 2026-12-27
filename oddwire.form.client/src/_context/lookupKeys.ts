import { COLLABORATIVE_SCOPE, GLOBAL_SCOPE } from './types';

export function isSafeLookupKey(key: unknown): key is string
{
    return typeof key === 'string' && key.trim().length > 0
        && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

export function requireFormScope(scope: unknown): asserts scope is string
{
    if (!isSafeLookupKey(scope) || scope === GLOBAL_SCOPE || scope === COLLABORATIVE_SCOPE)
        throw new Error('Invalid form resource scope');
}
