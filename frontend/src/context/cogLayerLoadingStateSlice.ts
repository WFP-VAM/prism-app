import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { LayerKey } from 'config/types';

import type { RootState } from './store';

type CogLayerLoadingState = {
  /** COG layers currently fetching tiles. */
  loadingLayerIds: LayerKey[];
  /**
   * COG layers that started loading and have since finished (loaded or failed).
   * Lets a consumer tell "finished" apart from "not started yet", which both
   * look like absence from `loadingLayerIds`.
   */
  settledLayerIds: LayerKey[];
};

export const cogLayerLoadingState = createSlice({
  name: 'cogLayerLoadingState',
  initialState: {
    loadingLayerIds: [],
    settledLayerIds: [],
  } as CogLayerLoadingState,
  reducers: {
    startLayerLoading: (state, { payload }: PayloadAction<LayerKey>) => {
      if (!state.loadingLayerIds.includes(payload)) {
        state.loadingLayerIds.push(payload);
      }
      state.settledLayerIds = state.settledLayerIds.filter(
        id => id !== payload,
      );
    },
    finishLayerLoading: (state, { payload }: PayloadAction<LayerKey>) => {
      const wasLoading = state.loadingLayerIds.includes(payload);
      state.loadingLayerIds = state.loadingLayerIds.filter(
        id => id !== payload,
      );
      if (wasLoading && !state.settledLayerIds.includes(payload)) {
        state.settledLayerIds.push(payload);
      }
    },
  },
});

export const { startLayerLoading, finishLayerLoading } =
  cogLayerLoadingState.actions;

export const cogLoadingLayerIdsSelector = (
  state: RootState,
): CogLayerLoadingState['loadingLayerIds'] =>
  state.cogLayerLoadingState.loadingLayerIds;

/**
 * True once every expected COG layer has started loading and finished.
 *
 * `loadingLayerIds` alone is not enough: a COG layer is code-split and only
 * dispatches `startLayerLoading` after it mounts and resolves its date, so
 * until then it is in neither list and would look "done".
 */
export const areCogLayersSettled = (
  state: RootState,
  expectedLayerIds: LayerKey[],
): boolean => {
  const { loadingLayerIds, settledLayerIds } = state.cogLayerLoadingState;
  return expectedLayerIds.every(
    id => settledLayerIds.includes(id) && !loadingLayerIds.includes(id),
  );
};

export default cogLayerLoadingState.reducer;
