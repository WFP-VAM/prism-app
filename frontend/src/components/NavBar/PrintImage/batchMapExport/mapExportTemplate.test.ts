import type { AspectRatio } from 'components/MapExport/types';
import type { LngLatBounds } from 'maplibre-gl';
import { resolveDateLocale } from 'utils/dateLocale';
import {
  EXPORT_LANGUAGE_PARAM,
  EXPORT_TIME_ZONE_PARAM,
} from 'utils/exportLanguage';
import type { DateCompatibleLayer } from 'utils/server-utils';

import {
  applyMapExportPrintTemplate,
  buildBatchExportUrls,
  buildScheduleExportOptions,
  buildScheduleExportPayload,
  buildScheduleExportUrl,
  getExportPageLocation,
} from './mapExportTemplate';

const defaultToggles = {
  fullLayerDescription: true,
  countryMask: false,
  mapLabelsVisibility: true,
  logoVisibility: true,
  legendVisibility: true,
  footerVisibility: true,
  batchMapsVisibility: true,
  bottomLogoVisibility: true,
};

const mapBounds = {
  getWest: () => 30,
  getSouth: () => -26,
  getEast: () => 41,
  getNorth: () => -10,
} as LngLatBounds;

const printSelectedLayer = {
  id: 'rainfall_blended_dekad',
  title: 'Rainfall',
} as DateCompatibleLayer;

const sharedTemplate = {
  origin: 'https://prism.example.org',
  exportPath: '/mozambique/export',
  baseSearchParams: new URLSearchParams('baselineLayerId=old-layer'),
  printSelectedLayer,
  mapBounds,
  mapDimensions: { aspectRatio: '4:3' as const },
  titleText: 'Mozambique - {date_coverage}',
  footerText: 'Footer text',
  footerTextSize: 12,
  logoPosition: 0,
  logoScale: 1,
  legendPosition: 1,
  legendScale: 0.8,
  bottomLogoScale: 1,
  toggles: defaultToggles,
  selectedBoundaries: ['MOZ01', 'MOZ02'],
  adminAreaRefs: [
    { area_id: 'MOZ01', name: 'Maputo' },
    { area_id: 'MOZ02', name: 'Gaza' },
  ],
  language: 'en',
};

describe('buildBatchExportUrls', () => {
  test('builds one export URL per date with JSON toggles', () => {
    const urls = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01', '2024-05-11'],
    });

    expect(urls).toHaveLength(2);
    const params = new URL(urls[0]).searchParams;
    expect(params.get('date')).toBe('2024-05-01');
    expect(params.get('hazardLayerIds')).toBe('rainfall_blended_dekad');
    expect(params.get('baselineLayerId')).toBeNull();
    expect(params.get('bounds')).toBe('30,-26,41,-10');
    expect(params.get('toggles')).toBe(
      JSON.stringify({
        fullLayerDescription: true,
        countryMask: false,
        mapLabelsVisibility: true,
        logoVisibility: true,
        legendVisibility: true,
        footerVisibility: true,
        bottomLogoVisibility: true,
      }),
    );
    expect(params.get('fullLayerDescription')).toBeNull();
  });

  test('includes language query param on each export URL', () => {
    const urls = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      language: 'pt',
    });
    const params = new URL(urls[0]).searchParams;
    expect(params.get(EXPORT_LANGUAGE_PARAM)).toBe('pt');
  });

  test('includes dateLocale resolved from the export language', () => {
    const urls = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      language: 'fr',
    });
    expect(new URL(urls[0]).searchParams.get('dateLocale')).toBe(
      resolveDateLocale('fr'),
    );
  });

  test('includes the requester time zone on each export URL', () => {
    const urls = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01', '2024-05-11'],
      timeZone: 'Pacific/Auckland',
    });
    urls.forEach(url => {
      expect(new URL(url).searchParams.get(EXPORT_TIME_ZONE_PARAM)).toBe(
        'Pacific/Auckland',
      );
    });
  });

  test('uses 2-letter language param for Arabic i18n key', () => {
    const urls = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      language: 'ar',
    });
    expect(new URL(urls[0]).searchParams.get(EXPORT_LANGUAGE_PARAM)).toBe('ar');
  });

  test('uses custom aspect ratio params when provided', () => {
    const [url] = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      mapDimensions: { aspectRatio: { w: 16, h: 9 } },
    });
    const params = new URL(url).searchParams;

    expect(params.get('aspectRatio')).toBe('Custom');
    expect(params.get('customWidth')).toBe('16');
    expect(params.get('customHeight')).toBe('9');
  });

  test('omits bounds when not available', () => {
    const [url] = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      mapBounds: null,
    });
    const params = new URL(url).searchParams;

    expect(params.get('bounds')).toBeNull();
  });
});

describe('buildScheduleExportUrl', () => {
  test('uses date and layer placeholders for cron substitution', () => {
    const url = buildScheduleExportUrl({
      ...sharedTemplate,
      selectedBoundaries: ['MOZ01'],
      viewportWidth: 1200,
      viewportHeight: 900,
      language: 'pt',
      timeZone: 'Pacific/Auckland',
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.get(EXPORT_TIME_ZONE_PARAM)).toBe(
      'Pacific/Auckland',
    );
    expect(parsed.searchParams.get('date')).toBe('{date}');
    expect(parsed.searchParams.get('hazardLayerIds')).toBe('{layer_id}');
    expect(parsed.searchParams.get('language')).toBe('pt');
    expect(parsed.searchParams.get('dateLocale')).toBe(resolveDateLocale('pt'));
    expect(parsed.searchParams.get('bounds')).toBe('30,-26,41,-10');
  });
});

describe('buildScheduleExportPayload', () => {
  test('stores admin area names and structured adminAreas metadata', () => {
    const payload = buildScheduleExportPayload({
      ...sharedTemplate,
      viewportWidth: 1200,
      viewportHeight: 900,
    });

    expect(payload.admin_areas).toBe('Maputo, Gaza');
    expect(payload.export_options.adminAreas).toEqual([
      { area_id: 'MOZ01', name: 'Maputo' },
      { area_id: 'MOZ02', name: 'Gaza' },
    ]);
    expect(payload.export_url).toContain('date={date}');
    expect(payload.export_options.queryParams.selectedBoundaries).toEqual([
      'MOZ01',
      'MOZ02',
    ]);
  });
});

describe('buildScheduleExportOptions', () => {
  test('builds export_options from the same template fields', () => {
    const options = buildScheduleExportOptions({
      ...sharedTemplate,
      selectedBoundaries: ['MOZ01'],
      viewportWidth: 1200,
      viewportHeight: 900,
      language: 'pt',
      timeZone: 'Pacific/Auckland',
    });

    expect(options.queryParams.language).toBe('pt');
    expect(options.queryParams.timeZone).toBe('Pacific/Auckland');

    expect(options.origin).toBe('https://prism.example.org');
    expect(options.queryParams.bounds).toBe('30,-26,41,-10');
    expect(options.queryParams.aspectRatio).toBe('4:3');
    expect(options.queryParams.toggles?.fullLayerDescription).toBe(true);
    expect(options.queryParams).not.toHaveProperty('date');
    expect(options.queryParams).not.toHaveProperty('hazardLayerIds');
    expect(options.adminAreas).toEqual([
      { area_id: 'MOZ01', name: 'Maputo' },
      { area_id: 'MOZ02', name: 'Gaza' },
    ]);
  });
});

describe('schedule/batch template parity', () => {
  test('schedule export URL matches batch URL except date and layer placeholders', () => {
    const [batchUrl] = buildBatchExportUrls({
      ...sharedTemplate,
      formattedDates: ['2024-05-01'],
      language: 'ar',
    });
    const batchParams = new URL(batchUrl).searchParams;

    const scheduleUrl = buildScheduleExportUrl({
      ...sharedTemplate,
      selectedBoundaries: ['MOZ01'],
      viewportWidth: 1200,
      viewportHeight: 900,
      language: 'ar',
    });
    const scheduleParams = new URL(scheduleUrl).searchParams;

    expect(scheduleParams.get('bounds')).toBe(batchParams.get('bounds'));
    expect(scheduleParams.get('language')).toBe(batchParams.get('language'));
    expect(scheduleParams.get('aspectRatio')).toBe(
      batchParams.get('aspectRatio'),
    );
    expect(scheduleParams.get('title')).toBe(batchParams.get('title'));
    expect(scheduleParams.get('toggles')).toBe(batchParams.get('toggles'));
    expect(scheduleParams.get('date')).toBe('{date}');
    expect(scheduleParams.get('hazardLayerIds')).toBe('{layer_id}');
    expect(batchParams.get('date')).toBe('2024-05-01');
    expect(batchParams.get('hazardLayerIds')).toBe('rainfall_blended_dekad');
  });
});

describe('getExportPageLocation', () => {
  test('derives export path and inherits search params', () => {
    const location = getExportPageLocation(
      'https://prism.example.org/mozambique?baselineLayerId=old-layer',
    );
    expect(location.origin).toBe('https://prism.example.org');
    expect(location.exportPath).toBe('/mozambique/export');
    expect(location.baseSearchParams.get('baselineLayerId')).toBe('old-layer');
  });
});

describe('applyMapExportPrintTemplate', () => {
  test('can round-trip through URLSearchParams', () => {
    const params = new URLSearchParams();
    applyMapExportPrintTemplate(params, {
      mapBounds,
      mapDimensions: { aspectRatio: 'A4-P' as AspectRatio },
      titleText: 'T',
      footerText: 'F',
      footerTextSize: 10,
      logoPosition: 0,
      logoScale: 1,
      legendPosition: 0,
      legendScale: 1,
      bottomLogoScale: 1,
      toggles: defaultToggles,
      selectedBoundaries: [],
    });
    expect(params.get('aspectRatio')).toBe('A4-P');
    expect(JSON.parse(params.get('toggles') ?? '{}')).toMatchObject({
      countryMask: false,
    });
  });
});
