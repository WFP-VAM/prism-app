import type { LayerType } from 'config/types';

import { isSelectableForBatchPrint } from './layers-utils';

const wms = { id: 'w', type: 'wms', validity: { forward: 1 } } as LayerType;
const stacCog = {
  id: 'c',
  type: 'cog',
  stacApiUrl: 'https://stac.example/stac',
  collection: 'col',
  validity: { forward: 1 },
} as unknown as LayerType;
const pathCog = {
  id: 'p',
  type: 'cog',
  path: 'https://example/x.tif',
  validity: { forward: 1 },
} as unknown as LayerType;

describe('isSelectableForBatchPrint', () => {
  test('accepts WMS and STAC-dated COG layers via config before dates load', () => {
    expect(isSelectableForBatchPrint(wms, {})).toBe(true);
    expect(isSelectableForBatchPrint(stacCog, {})).toBe(true);
  });

  test('uses loaded dates when present', () => {
    expect(
      isSelectableForBatchPrint(stacCog, {
        c: [{ displayDate: 1, queryDate: 1 }],
      } as any),
    ).toBe(true);
  });

  test('rejects direct-path COGs (no timeline) and other layer types', () => {
    expect(isSelectableForBatchPrint(pathCog, {})).toBe(false);
    expect(
      isSelectableForBatchPrint({ id: 'x', type: 'point_data' } as any, {}),
    ).toBe(false);
  });
});
