import { createContext } from 'react';

/**
 * Loading state for COG layers is keyed by layer id. The export/print map
 * renders its own instance of a layer that is usually also on the live map, so
 * export instances use a scoped key to keep the two from marking each other
 * loaded. Empty scope (the live map) uses the plain layer id.
 */
export const EXPORT_COG_LOADING_SCOPE = 'export';

export const CogLoadingScopeContext = createContext<string>('');

export const cogLoadingKey = (scope: string, layerId: string): string =>
  scope ? `${scope}:${layerId}` : layerId;

/** Loading keys of the COG layers an export map is expected to draw. */
export const getExpectedCogLoadingKeys = (
  layers: { id: string; type: string }[],
): string[] =>
  layers
    .filter(l => l.type === 'cog')
    .map(l => cogLoadingKey(EXPORT_COG_LOADING_SCOPE, l.id));
