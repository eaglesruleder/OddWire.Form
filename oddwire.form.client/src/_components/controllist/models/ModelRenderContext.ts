import { createContext } from 'react';
import type { ModelMap, ModelPath } from './resolveModel';

export const ModelRenderContext = createContext<{ models: ModelMap; path: ModelPath; authoring?: boolean }>({ models: {}, path: [] });
