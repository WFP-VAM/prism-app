import {
  areCogLayersSettled,
  cogLayerLoadingState,
  cogLoadingLayerIdsSelector,
  finishLayerLoading,
  resetLayerLoading,
  startLayerLoading,
} from './cogLayerLoadingStateSlice';
import type { RootState } from './store';

describe('cogLayerLoadingStateSlice', () => {
  const reducer = cogLayerLoadingState.reducer;

  it('starts and finishes loading for a layer id', () => {
    let state = reducer(undefined, startLayerLoading('ndvi_dekad'));
    expect(state.loadingLayerIds).toEqual(['ndvi_dekad']);

    state = reducer(state, finishLayerLoading('ndvi_dekad'));
    expect(state.loadingLayerIds).toEqual([]);
  });

  it('deduplicates startLayerLoading for the same id', () => {
    let state = reducer(undefined, startLayerLoading('ndvi_dekad'));
    state = reducer(state, startLayerLoading('ndvi_dekad'));
    expect(state.loadingLayerIds).toEqual(['ndvi_dekad']);
  });

  it('exposes loading ids via selector', () => {
    const rootState = {
      cogLayerLoadingState: {
        loadingLayerIds: ['ndvi_dekad'],
        settledLayerIds: [],
      },
    } as unknown as RootState;
    expect(cogLoadingLayerIdsSelector(rootState)).toEqual(['ndvi_dekad']);
  });
});

describe('cogLayerLoadingStateSlice settled tracking', () => {
  const reducer = cogLayerLoadingState.reducer;
  const rootOf = (cogLayerLoadingStateValue: ReturnType<typeof reducer>) =>
    ({
      cogLayerLoadingState: cogLayerLoadingStateValue,
    }) as unknown as RootState;

  it('records a layer as settled only after it started and finished', () => {
    let state = reducer(undefined, finishLayerLoading('ndvi_dekad'));
    expect(state.settledLayerIds).toEqual([]);

    state = reducer(state, startLayerLoading('ndvi_dekad'));
    expect(state.settledLayerIds).toEqual([]);

    state = reducer(state, finishLayerLoading('ndvi_dekad'));
    expect(state.settledLayerIds).toEqual(['ndvi_dekad']);
  });

  it('clears settled when a layer starts loading again', () => {
    let state = reducer(undefined, startLayerLoading('ndvi_dekad'));
    state = reducer(state, finishLayerLoading('ndvi_dekad'));
    state = reducer(state, startLayerLoading('ndvi_dekad'));
    expect(state.settledLayerIds).toEqual([]);
    expect(state.loadingLayerIds).toEqual(['ndvi_dekad']);
  });

  it('resetLayerLoading forgets both loading and settled state', () => {
    let state = reducer(undefined, startLayerLoading('a'));
    state = reducer(state, startLayerLoading('b'));
    state = reducer(state, finishLayerLoading('b'));
    state = reducer(state, resetLayerLoading('a'));
    state = reducer(state, resetLayerLoading('b'));
    expect(state).toEqual({ loadingLayerIds: [], settledLayerIds: [] });
  });

  describe('areCogLayersSettled', () => {
    it('is true when there are no expected COG layers', () => {
      expect(
        areCogLayersSettled(rootOf(reducer(undefined, { type: '' })), []),
      ).toBe(true);
    });

    it('is false for an expected layer that has not started yet', () => {
      const state = reducer(undefined, { type: '' });
      expect(areCogLayersSettled(rootOf(state), ['ndvi_dekad'])).toBe(false);
    });

    it('is false while an expected layer is loading', () => {
      const state = reducer(undefined, startLayerLoading('ndvi_dekad'));
      expect(areCogLayersSettled(rootOf(state), ['ndvi_dekad'])).toBe(false);
    });

    it('is true once every expected layer has finished', () => {
      let state = reducer(undefined, startLayerLoading('a'));
      state = reducer(state, startLayerLoading('b'));
      state = reducer(state, finishLayerLoading('a'));
      expect(areCogLayersSettled(rootOf(state), ['a', 'b'])).toBe(false);

      state = reducer(state, finishLayerLoading('b'));
      expect(areCogLayersSettled(rootOf(state), ['a', 'b'])).toBe(true);
    });

    it('ignores layers that are not expected', () => {
      const state = reducer(undefined, startLayerLoading('other'));
      expect(areCogLayersSettled(rootOf(state), [])).toBe(true);
    });
  });
});
