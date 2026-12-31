import { createSlice, PayloadAction } from '@reduxjs/toolkit';

import type { RootState } from './store';

type CogLayerLoadingState = {
  /** COG layers currently fetching tiles. */
  loadingLayerIds: string[];
  /**
   * COG layers that started loading and have since finished (loaded or failed).
   * Lets a consumer tell "finished" apart from "not started yet", which both
   * look like absence from `loadingLayerIds`.
   */
  settledLayerIds: string[];
};

export const cogLayerLoadingState = createSlice({
  name: 'cogLayerLoadingState',
  initialState: {
    loadingLayerIds: [],
    settledLayerIds: [],
  } as CogLayerLoadingState,
  reducers: {
    startLayerLoading: (state, { payload }: PayloadAction<string>) => {
      if (!state.loadingLayerIds.includes(payload)) {
        state.loadingLayerIds.push(payload);
      }
      state.settledLayerIds = state.settledLayerIds.filter(
        id => id !== payload,
      );
    },
    /** Forget a layer entirely (e.g. when its component unmounts). */
    resetLayerLoading: (state, { payload }: PayloadAction<string>) => {
      state.loadingLayerIds = state.loadingLayerIds.filter(
        id => id !== payload,
      );
      state.settledLayerIds = state.settledLayerIds.filter(
        id => id !== payload,
      );
    },
    finishLayerLoading: (state, { payload }: PayloadAction<string>) => {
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

export const { startLayerLoading, finishLayerLoading, resetLayerLoading } =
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
  expectedLayerIds: string[],
): boolean => {
  const { loadingLayerIds, settledLayerIds } = state.cogLayerLoadingState;
  return expectedLayerIds.every(
    id => settledLayerIds.includes(id) && !loadingLayerIds.includes(id),
  );
};

export default cogLayerLoadingState.reducer;
