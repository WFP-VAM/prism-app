import { isCustomRatio } from 'components/MapExport/aspectRatioConstants';
import type { AdminCodeString } from 'config/types';
import type { LngLatBounds } from 'maplibre-gl';
import {
  type AdminAreaRef,
  formatAdminAreaRefsForDisplay,
} from 'utils/adminAreaSelection';
import { getMapExportPageOrigin } from 'utils/constants';
import { EXPORT_DATE_LOCALE_PARAM, resolveDateLocale } from 'utils/dateLocale';
import {
  EXPORT_LANGUAGE_PARAM,
  EXPORT_TIME_ZONE_PARAM,
  toExportLanguageParam,
} from 'utils/exportLanguage';
import type { ScheduleExportOptions } from 'utils/mapExportSchedulesApi';

import type { MapDimensions, Toggles } from '../printConfig.context';
import type { BuildBatchExportUrlsInput } from './types';

/** Print layout fields shared by batch export URLs and schedule export_options. */
export type MapExportPrintTemplate = {
  mapBounds: LngLatBounds | null;
  mapDimensions: MapDimensions;
  titleText: string;
  footerText: string;
  footerTextSize: number;
  logoPosition: number;
  logoScale: number;
  legendPosition: number;
  legendScale: number;
  bottomLogoScale: number;
  toggles: Toggles;
  selectedBoundaries: AdminCodeString[];
};

export type BuildScheduleExportOptionsInput = MapExportPrintTemplate & {
  origin: string;
  exportPath: string;
  mapBounds: LngLatBounds;
  viewportWidth: number;
  viewportHeight: number;
  adminAreaRefs: AdminAreaRef[];
  language?: string;
  /** Requester's IANA time zone for the publication date. */
  timeZone?: string;
};

export type ExportPageLocation = {
  origin: string;
  exportPath: string;
  baseSearchParams: URLSearchParams;
};

/** Resolve export page origin/path and inherit current app query params. */
export function getExportPageLocation(
  pageHref: string = window.location.href,
): ExportPageLocation {
  const pageUrl = new URL(pageHref);
  const { pathname, search } = pageUrl;
  return {
    origin: getMapExportPageOrigin(pageUrl),
    exportPath: `${pathname.replace(/\/$/, '')}/export`,
    baseSearchParams: new URLSearchParams(search),
  };
}

function boundsString(mapBounds: LngLatBounds): string {
  return `${mapBounds.getWest()},${mapBounds.getSouth()},${mapBounds.getEast()},${mapBounds.getNorth()}`;
}

/** Human-readable admin area names stored on the schedule for admin display. */
export function formatScheduleAdminAreas(
  adminAreaRefs: AdminAreaRef[],
): string {
  return formatAdminAreaRefsForDisplay(adminAreaRefs);
}

export function exportTogglesForUrl(toggles: Toggles): Record<string, boolean> {
  return {
    fullLayerDescription: toggles.fullLayerDescription,
    countryMask: toggles.countryMask,
    mapLabelsVisibility: toggles.mapLabelsVisibility,
    logoVisibility: toggles.logoVisibility,
    legendVisibility: toggles.legendVisibility,
    footerVisibility: toggles.footerVisibility,
    bottomLogoVisibility: toggles.bottomLogoVisibility,
  };
}

/** Apply shared print template fields to export URL search params. */
export function applyMapExportPrintTemplate(
  params: URLSearchParams,
  template: MapExportPrintTemplate,
): void {
  if (template.mapBounds) {
    params.set('bounds', boundsString(template.mapBounds));
  }

  params.set('mapWidth', '100');
  params.set('mapHeight', '100');

  if (isCustomRatio(template.mapDimensions.aspectRatio)) {
    params.set('aspectRatio', 'Custom');
    params.set('customWidth', String(template.mapDimensions.aspectRatio.w));
    params.set('customHeight', String(template.mapDimensions.aspectRatio.h));
  } else {
    params.set('aspectRatio', template.mapDimensions.aspectRatio);
  }

  params.set('title', template.titleText);
  params.set('footer', template.footerText);
  params.set('footerTextSize', String(template.footerTextSize));
  params.set('logoPosition', String(template.logoPosition));
  params.set('logoScale', String(template.logoScale));
  params.set('legendPosition', String(template.legendPosition));
  params.set('legendScale', String(template.legendScale));
  params.set('bottomLogoScale', String(template.bottomLogoScale));
  params.set('toggles', JSON.stringify(exportTogglesForUrl(template.toggles)));

  if (template.selectedBoundaries.length > 0) {
    params.set('selectedBoundaries', template.selectedBoundaries.join(','));
  }
}

function printTemplateFromBatchInput(
  input: BuildBatchExportUrlsInput,
): MapExportPrintTemplate {
  return {
    mapBounds: input.mapBounds,
    mapDimensions: input.mapDimensions,
    titleText: input.titleText,
    footerText: input.footerText,
    footerTextSize: input.footerTextSize,
    logoPosition: input.logoPosition,
    logoScale: input.logoScale,
    legendPosition: input.legendPosition,
    legendScale: input.legendScale,
    bottomLogoScale: input.bottomLogoScale,
    toggles: input.toggles,
    selectedBoundaries: input.selectedBoundaries,
  };
}

export function buildBatchExportUrls(
  input: BuildBatchExportUrlsInput,
): string[] {
  const template = printTemplateFromBatchInput(input);

  return input.formattedDates
    .filter((date): date is string => date !== undefined)
    .map(date => {
      const params = new URLSearchParams(input.baseSearchParams);
      params.set('date', date);
      params.set('hazardLayerIds', input.printSelectedLayer.id);
      params.delete('baselineLayerId');
      applyMapExportPrintTemplate(params, template);
      if (input.language) {
        params.set(
          EXPORT_LANGUAGE_PARAM,
          toExportLanguageParam(input.language),
        );
      }
      params.set(EXPORT_DATE_LOCALE_PARAM, resolveDateLocale(input.language));
      if (input.timeZone) {
        params.set(EXPORT_TIME_ZONE_PARAM, input.timeZone);
      }
      return `${input.origin}${input.exportPath}?${params.toString()}`;
    });
}

function scheduleQueryParamsFromTemplate(
  template: MapExportPrintTemplate & { mapBounds: LngLatBounds },
  language?: string,
  timeZone?: string,
): ScheduleExportOptions['queryParams'] {
  const queryParams: ScheduleExportOptions['queryParams'] = {
    bounds: boundsString(template.mapBounds),
    mapWidth: 100,
    mapHeight: 100,
    title: template.titleText,
    footer: template.footerText,
    footerTextSize: template.footerTextSize,
    logoPosition: template.logoPosition,
    logoScale: template.logoScale,
    legendPosition: template.legendPosition,
    legendScale: template.legendScale,
    bottomLogoScale: template.bottomLogoScale,
    toggles: exportTogglesForUrl(template.toggles),
  };

  if (isCustomRatio(template.mapDimensions.aspectRatio)) {
    queryParams.aspectRatio = 'Custom';
    queryParams.customWidth = template.mapDimensions.aspectRatio.w;
    queryParams.customHeight = template.mapDimensions.aspectRatio.h;
  } else {
    queryParams.aspectRatio = template.mapDimensions.aspectRatio;
  }

  if (template.selectedBoundaries.length > 0) {
    queryParams.selectedBoundaries = [...template.selectedBoundaries];
  }

  if (language) {
    queryParams.language = toExportLanguageParam(language);
  }
  queryParams.dateLocale = resolveDateLocale(language);

  if (timeZone) {
    queryParams.timeZone = timeZone;
  }

  return queryParams;
}

export function buildScheduleExportOptions(
  input: BuildScheduleExportOptionsInput,
): ScheduleExportOptions {
  const options: ScheduleExportOptions = {
    origin: input.origin,
    exportPath: input.exportPath,
    queryParams: scheduleQueryParamsFromTemplate(
      input,
      input.language,
      input.timeZone,
    ),
    viewportWidth: input.viewportWidth,
    viewportHeight: input.viewportHeight,
  };

  if (input.adminAreaRefs.length > 0) {
    options.adminAreas = input.adminAreaRefs;
  }

  return options;
}

/** Template export URL stored on the schedule; cron substitutes ``{date}`` and ``{layer_id}``. */
export function buildScheduleExportUrl(
  input: BuildScheduleExportOptionsInput,
): string {
  const params = new URLSearchParams();
  applyMapExportPrintTemplate(params, {
    ...input,
    mapBounds: input.mapBounds,
  });
  params.delete('baselineLayerId');
  if (input.language) {
    params.set(EXPORT_LANGUAGE_PARAM, toExportLanguageParam(input.language));
  }
  params.set(EXPORT_DATE_LOCALE_PARAM, resolveDateLocale(input.language));
  if (input.timeZone) {
    params.set(EXPORT_TIME_ZONE_PARAM, input.timeZone);
  }
  const query = params.toString();
  // Append without URLSearchParams so cron/backend see literal ``{date}`` / ``{layer_id}``.
  const queryWithPlaceholders = query
    ? `${query}&date={date}&hazardLayerIds={layer_id}`
    : 'date={date}&hazardLayerIds={layer_id}';
  return `${input.origin}${input.exportPath}?${queryWithPlaceholders}`;
}

export type ScheduleExportPayload = {
  export_url: string;
  export_options: ScheduleExportOptions;
  admin_areas: string;
};

export function buildScheduleExportPayload(
  input: BuildScheduleExportOptionsInput,
): ScheduleExportPayload {
  return {
    export_url: buildScheduleExportUrl(input),
    export_options: buildScheduleExportOptions(input),
    admin_areas: formatScheduleAdminAreas(input.adminAreaRefs),
  };
}
