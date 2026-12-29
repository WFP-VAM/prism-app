import { preloadLayerDatesForWMS } from './server-utils';

const mockFetch = jest.fn();

jest.mock('./fetch-with-timeout', () => ({
  fetchWithTimeout: (...args: unknown[]) => mockFetch(...args),
}));

jest.mock('config', () => ({
  ...jest.requireActual('config'),
  appConfig: { serversUrls: { wms: [], wcs: [] } },
}));

const stac = 'https://stac.example/stac';
jest.mock('config/utils', () => ({
  ...jest.requireActual('config/utils'),
  LayerDefinitions: {
    a_cog: {
      id: 'a_cog',
      type: 'cog',
      stacApiUrl: 'https://stac.example/stac',
      collection: 'shared',
    },
    b_cog: {
      id: 'b_cog',
      type: 'cog',
      stacApiUrl: 'https://stac.example/stac',
      collection: 'shared',
    },
    c_cog: {
      id: 'c_cog',
      type: 'cog',
      stacApiUrl: 'https://stac.example/stac',
      collection: 'other',
    },
  },
}));

describe('preloadLayerDatesForWMS STAC dates', () => {
  test('fetches each STAC collection once and maps it to every layer', async () => {
    mockFetch.mockImplementation(async (url: string) => ({
      json: async () => ({
        features: [
          { properties: { datetime: '2026-12-11T00:00:00Z' } },
          { properties: { datetime: '2026-12-21T00:00:00Z' } },
        ],
      }),
      url,
    }));

    const dates = await preloadLayerDatesForWMS(jest.fn());

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls.map(c => c[0]).join(' ')).toContain(
      `${stac}/search?collections=shared`,
    );
    expect(dates.a_cog).toEqual(dates.b_cog);
    expect(dates.a_cog).toHaveLength(2);
    expect(dates.c_cog).toHaveLength(2);
  });
});
