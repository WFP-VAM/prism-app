import { PublicClientApplication } from '@azure/msal-browser';
import { cloneDeep, get, has, isPlainObject, merge, mergeWith } from 'lodash';

import afghanistan from './afghanistan';
import bhutan from './bhutan';
import cambodia from './cambodia';
import cameroon from './cameroon';
import colombia from './colombia';
import countriesWithPreprocessedDates from './countriesWithPreprocessedDates.json';
import cuba from './cuba';
import ecuador from './ecuador';
import global from './global';
import haiti from './haiti';
import honduras from './honduras';
import indonesia from './indonesia';
import jordan from './jordan';
import kyrgyzstan from './kyrgyzstan';
import malawi from './malawi';
import mongolia from './mongolia';
import mozambique from './mozambique';
import mozambique_basins from './mozambique_basins';
import myanmar from './myanmar';
import namibia from './namibia';
import nepal from './nepal';
import nigeria from './nigeria';
import rbd from './rbd';
import shared from './shared';
import sierraleone from './sierraleone';
import somalia from './somalia';
import southsudan from './southsudan';
import srilanka from './srilanka';
import sudan from './sudan';
import tajikistan from './tajikistan';
import tanzania from './tanzania';
// list countries that have a preprocessed-layer-dates.json file
// to avoid a failed network call on each layer activation
import uganda from './uganda';
import ukraine from './ukraine';
import universal from './universal';
import zambia from './zambia';
import zimbabwe from './zimbabwe';

// Upload the boundary URL to S3 to enable the use of the API in a local environment.
const DEFAULT_BOUNDARIES_FOLDER =
  'https://prism-admin-boundaries.s3.us-east-2.amazonaws.com';

export const configMap = {
  afghanistan,
  bhutan,
  cambodia,
  cameroon,
  colombia,
  cuba,
  ecuador,
  global,
  haiti,
  honduras,
  indonesia,
  jordan,
  kyrgyzstan,
  malawi,
  mongolia,
  mozambique,
  mozambique_basins,
  myanmar,
  namibia,
  nepal,
  nigeria,
  rbd,
  sierraleone,
  somalia,
  southsudan,
  srilanka,
  sudan,
  tajikistan,
  tanzania,
  ukraine,
  universal,
  zambia,
  zimbabwe,
  uganda,
} as const;

export type Country = keyof typeof configMap;

const DEFAULT: Country = 'mozambique';

const {
  REACT_APP_COUNTRY: COUNTRY,
  REACT_APP_OAUTH_CLIENT_ID: CLIENT_ID,
  REACT_APP_OAUTH_AUTHORITY: AUTHORITY,
  REACT_APP_OAUTH_REDIRECT_URI: REDIRECT_URI,
  REACT_APP_TESTING: TESTING,
  REACT_APP_QA_MODE: QA_MODE,
  REACT_APP_USE_STAGING: USE_STAGING,
} = process.env;

// When true, the dashboard read API is asked to also return status=staging
// dashboards (see useDashboardConfig). Off in production builds.
const useStagingDashboards = USE_STAGING === 'true';

const safeCountry =
  COUNTRY && has(configMap, COUNTRY.toLocaleLowerCase())
    ? (COUNTRY.toLocaleLowerCase() as Country)
    : DEFAULT;

const {
  defaultBoundariesFile,
  rawTables,
  rawReports,
}: {
  defaultBoundariesFile: string;
  rawTables: Record<string, any>;
  rawReports: Record<string, any>;
} = configMap[safeCountry];

const {
  defaultConfig,
  sharedLayers,
  translation: sharedTranslation,
  sharedLegends,
} = shared;

// Perform deep merges between shared and country-specific configurations
// Dashboard row definitions: loaded from the geospatial API
// (GET /dashboards?country=<safeCountry>; see useDashboardConfig).
const appConfig: Record<string, any> = merge(
  {},
  defaultConfig,
  configMap[safeCountry].appConfig,
);

// A country's `chart_data` is merged key by key over the shared one, so arrays
// it sets (`fields`, `levels`) replace the shared arrays entirely; lodash would
// otherwise merge them index by index. The result is cloned so resolved layers
// never share arrays with the shared config.
export const mergeChartData = (
  objValue: unknown,
  srcValue: unknown,
  key: string,
) =>
  key === 'chart_data' && isPlainObject(objValue) && isPlainObject(srcValue)
    ? cloneDeep({
        ...(objValue as Record<string, unknown>),
        ...(srcValue as Record<string, unknown>),
      })
    : undefined;

// Charts need admin levels. A layer can define its own `chart_data.levels`;
// otherwise the country-wide `chartLevels` from prism.json is used. Countries
// without either don't get charts, even for layers with shared `chart_data`.
const resolveChartData = (layer: Record<string, any>, chartLevels: unknown) => {
  if (!layer.chart_data) {
    return layer;
  }
  const levels = layer.chart_data.levels ?? chartLevels;
  if (!levels) {
    const { chart_data: _chartData, ...rest } = layer;
    return rest;
  }
  return { ...layer, chart_data: { ...layer.chart_data, levels } };
};

export function getRawLayers(
  country: Country,
  filter = false,
): Record<string, any> {
  const countryLayerIds = JSON.stringify(get(configMap, country, {}));
  const chartLevels = get(configMap[country], 'appConfig.chartLevels');

  return Object.fromEntries(
    Object.entries(
      mergeWith(
        {},
        // we initialize with country layers to maintain the order
        configMap[country].rawLayers,
        sharedLayers,
        configMap[country].rawLayers,
        mergeChartData,
      ),
    )
      // Filter layers that appear in the country config
      .filter(([key, _layer]) => !filter || countryLayerIds.includes(key))
      .map(([key, layer]) => {
        if (typeof layer.legend === 'string') {
          if (!sharedLegends[layer.legend]) {
            throw new Error(
              `Legend '${layer.legend}' could not be found in shared legends.`,
            );
          }

          layer.legend = sharedLegends[layer.legend] || layer.legend;
        }
        return [key, resolveChartData(layer, chartLevels)];
      }),
  );
}

// Translation priority order (later values override earlier):
// 1. Base: sharedTranslation[key] (shared language files from config/shared)
// 2. Override: value (country-specific translation overrides shared)
export function getTranslation(country: Country): Record<string, any> {
  const countryTranslation = get(configMap[country], 'translation', {});
  // Always seed English so the shared English file loads as the i18n
  // fallback, even for countries that declare no translation override.
  const baseTranslation = { en: {}, ...countryTranslation };
  return Object.fromEntries(
    Object.entries(
      QA_MODE || TESTING
        ? merge({}, sharedTranslation, baseTranslation)
        : baseTranslation,
    ).map(([key, value]) => [
      key,
      merge({}, sharedTranslation[key] || {}, value),
    ]),
  );
}

const rawLayers = getRawLayers(safeCountry);
const translation = getTranslation(safeCountry);

const msalConfig = {
  auth: {
    clientId: CLIENT_ID!,
    authority: AUTHORITY!,
    redirectUri: REDIRECT_URI!,
  },
};

const msalRequest = {
  scopes: ['openid', 'profile'],
};

const msalInstance = new PublicClientApplication(msalConfig);

const authRequired: boolean =
  !TESTING && get(appConfig, 'WFPAuthRequired', false);

const enableNavigationDropdown: boolean = get(
  appConfig,
  'enableNavigationDropdown',
  false,
);

const defaultBoundariesPath = `${DEFAULT_BOUNDARIES_FOLDER}/${defaultBoundariesFile}`;

export {
  appConfig,
  authRequired,
  countriesWithPreprocessedDates,
  defaultBoundariesPath,
  enableNavigationDropdown,
  msalInstance,
  msalRequest,
  rawLayers,
  rawReports,
  rawTables,
  safeCountry,
  translation,
  useStagingDashboards,
};
