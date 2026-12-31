import cogReducer from 'context/cogLayerLoadingStateSlice';
import {
  finishLayerLoading,
  startLayerLoading,
} from 'context/cogLayerLoadingStateSlice';
import type { RootState } from 'context/store';

import { areExportLayersReady, areLayersDataLoaded } from './exportReadiness';

const makeState = ({
  data = [],
  dates = [],
  cog = cogReducer(undefined, { type: '' }),
}: {
  data?: string[];
  dates?: string[];
  cog?: ReturnType<typeof cogReducer>;
}) =>
  ({
    mapState: { loadingLayerIds: data },
    serverState: { loadingLayerIds: dates },
    cogLayerLoadingState: cog,
  }) as unknown as RootState;

describe('areLayersDataLoaded', () => {
  it('is true when nothing is loading', () => {
    expect(areLayersDataLoaded(makeState({}), ['a', 'b'])).toBe(true);
  });

  it('is false while a selected layer is fetching data', () => {
    expect(areLayersDataLoaded(makeState({ data: ['a'] }), ['a', 'b'])).toBe(
      false,
    );
  });

  it('is false while a selected layer is fetching its dates', () => {
    expect(areLayersDataLoaded(makeState({ dates: ['b'] }), ['a', 'b'])).toBe(
      false,
    );
  });

  it('ignores layers that are not selected (background date preloads)', () => {
    expect(
      areLayersDataLoaded(makeState({ data: ['x'], dates: ['y'] }), ['a']),
    ).toBe(true);
  });
});

describe('areExportLayersReady', () => {
  const layers = [
    { id: 'ftw', type: 'cog' },
    { id: 'points', type: 'point_data' },
  ];

  it('waits for the COG to start and finish, and for data', () => {
    expect(areExportLayersReady(makeState({}), layers)).toBe(false);

    let cog = cogReducer(undefined, startLayerLoading('export:ftw'));
    expect(areExportLayersReady(makeState({ cog }), layers)).toBe(false);

    cog = cogReducer(cog, finishLayerLoading('export:ftw'));
    expect(areExportLayersReady(makeState({ cog }), layers)).toBe(true);
    expect(
      areExportLayersReady(makeState({ cog, data: ['points'] }), layers),
    ).toBe(false);
  });

  it('is true for a map with no COG layers once data has loaded', () => {
    expect(
      areExportLayersReady(makeState({}), [{ id: 'wms', type: 'wms' }]),
    ).toBe(true);
  });
});
