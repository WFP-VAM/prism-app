import { areCogLayersSettled } from 'context/cogLayerLoadingStateSlice';
import type { RootState } from 'context/store';

import { getExpectedCogLoadingKeys } from './cogLoadingScopeContext';

type ExportLayer = { id: string; type: string };

/**
 * True when none of the given layers is still fetching its data
 * (`loadLayerData` for admin-level, impact, point and composite layers) or its
 * available dates. Until then no map source exists for them, so MapLibre
 * reports the map as loaded.
 *
 * Limited to the given layers: dates are also preloaded in the background for
 * layers that are not on the map.
 */
export const areLayersDataLoaded = (
  state: RootState,
  layerIds: string[],
): boolean => {
  const dataLoading = state.mapState.loadingLayerIds as string[];
  const datesLoading = state.serverState.loadingLayerIds as string[];
  return layerIds.every(
    id => !dataLoading.includes(id) && !datesLoading.includes(id),
  );
};

/**
 * Everything MapLibre's own loaded flags can't see for these layers: COG tiles
 * drawn by deck.gl, and data or dates that haven't arrived yet.
 */
export const areExportLayersReady = (
  state: RootState,
  layers: ExportLayer[],
): boolean =>
  areLayersDataLoaded(
    state,
    layers.map(l => l.id),
  ) && areCogLayersSettled(state, getExpectedCogLoadingKeys(layers));
