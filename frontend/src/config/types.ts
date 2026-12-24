import 'reflect-metadata';

import { FeatureCollection, GeoJSON } from 'geojson';
import { TFunction } from 'i18next';
import { every, map } from 'lodash';
import {
  FillLayerSpecification,
  FilterSpecification,
  LineLayerSpecification,
  MapLayerMouseEvent,
} from 'maplibre-gl';
import React from 'react';
import { Dispatch } from 'redux';

import type { PopupMetaData } from '../context/tooltipStateSlice';
import { rawLayers } from '.';
import { AggregationOperations } from './aggregationOperations';
import type { ReportKey, TableKey } from './utils';

// TODO currently unused. Could be harnessed within admin levels key typing
export type BoundaryKey = 'CODE' | 'CODE1' | 'CODE2';

const optionalMetadataKey = Symbol('optional_property');

// Master Layer type definition. All types/classes looking to exhaust cover of all layer types (nso, wms, etc) should extend upon this type via LayerType['type']
export type LayerType =
  | BoundaryLayerProps
  | WMSLayerProps
  | CogLayerProps
  | AdminLevelDataLayerProps
  | ImpactLayerProps
  | PointDataLayerProps
  | CompositeLayerProps
  | StaticRasterLayerProps
  | AnticipatoryActionLayerProps
  | GeojsonDataLayerProps
  | PmtilesVectorLayerProps;

type UnionToIntersection<U> = (U extends any ? (k: U) => void : never) extends (
  k: infer I,
) => void
  ? I
  : never;

export type LayerKey = keyof UnionToIntersection<typeof rawLayers>;

export type MenuGroupItem = {
  id: string;
  label: string;
  main?: boolean;
};

export type MenuGroup = {
  groupTitle: string;
  activateAll: boolean;
  layers: MenuGroupItem[];
};

/**
 * Check if a string/object is an explicitly defined layer in layers.json
 * @param layerKey the string/object to check
 */
export const isLayerKey = (layerKey: string | MenuGroup) => {
  if (typeof layerKey === 'string') {
    return layerKey in rawLayers;
  }
  // check every layer in group
  const layers = map(layerKey.layers, 'id');
  return every(layers, layer => layer in rawLayers);
};

/**
 * Whether a selected layer should contribute its dates to the timeline and
 * the default date.
 *
 * Ungrouped layers and a group's main layer always count. A non-main layer
 * counts only when that group's main layer is not also selected.
 */
export const shouldIncludeLayerDates = (
  layerId: string,
  layers: LayerType[],
) => {
  const selectedIds = new Set(layers.map(layer => layer.id));
  return !layers.some(({ group }) => {
    const item = group?.layers?.find(layer => layer.id === layerId);
    return (
      !!item &&
      !item.main &&
      !!group?.layers.some(layer => layer.main && selectedIds.has(layer.id))
    );
  });
};

/**
 * Decorator to mark a property on a class type as optional. This allows us to get a list of all required keys at
 * runtime for type checking.
 *
 * Note this has nothing to do with how TypeScript compile-time checking, this is *only* for runtime checks.
 * @param target
 * @param propertyKey
 */
export function optional(target: any, propertyKey: string) {
  const existingKeys: string[] =
    Reflect.getMetadata(optionalMetadataKey, target) || [];
  return Reflect.defineMetadata(
    optionalMetadataKey,
    existingKeys.concat(propertyKey),
    target,
  );
}

export function makeRequired(target: any, propertyKey: string) {
  const existingKeys: string[] =
    Reflect.getMetadata(optionalMetadataKey, target) || [];
  return Reflect.defineMetadata(
    optionalMetadataKey,
    existingKeys.filter(v => v !== propertyKey),
    target,
  );
}

// Generic that verifies that type `T` is a class (basically that it has a constructor)
export type ClassType<T> = { new (...args: any): T };
// create a generic type https://jpwilliams.dev/how-to-unpack-the-return-type-of-a-promise-in-typescript
export type AsyncReturnType<T extends (...args: any) => any> =
  // if T matches this signature and returns a Promise, extract
  // U (the type of the resolved promise) and use that, or...
  T extends (...args: any) => Promise<infer U>
    ? U // if T matches this signature and returns anything else, // extract the return value U and use that, or...
    : T extends (...args: any) => infer U
      ? U // if everything goes to hell, return an `any`
      : any;

/*
 * Get an array of required keys for a class.
 *
 * This has 2 requirements:
 * 1. The class must be instantiable with a no-argument constructor
 * 2. Optional keys should be decorated with `@optional` (or else they will be considered required)
 * @param constructor
 */
export function requiredKeysForClassType(constructor: ClassType<any>) {
  const target = new constructor();
  const allKeys = Object.getOwnPropertyNames(target);
  const optionalKeys = Reflect.getMetadata(optionalMetadataKey, target) || [];
  return allKeys.filter(k => !optionalKeys.includes(k));
}

/**
 * Guard function to check whether a given object is an instance of `classType`.
 * @param classType
 * @param maybeType Object to check.
 * @param logErrors Flag to print out a verbose error message to the console if the object fails
 * @param id
 */
export function checkRequiredKeys<T extends Record<string, any>>(
  classType: ClassType<T>,
  maybeType: Record<string, any>,

  logErrors = false,
  id?: string,
): maybeType is T {
  const requiredKeys = requiredKeysForClassType(classType);
  const missingKey = requiredKeys.find(
    k => !Object.prototype.hasOwnProperty.call(maybeType, k),
  );

  if (logErrors) {
    if (missingKey) {
      console.error(
        `Object %o is invalid: Missing required property '${missingKey}'.`,
        maybeType,
      );
    }

    // Log warnings for keys that aren't a part of this definition

    const target = new classType();
    const allKeys = Object.getOwnPropertyNames(target);
    Object.keys(maybeType)
      .filter(key => !allKeys.includes(key))
      .forEach(key =>
        console.warn(
          `Found unknown key '${key}' on config for ${id || maybeType.id}`,
        ),
      );
  }
  return !missingKey;
}

export type LegendLabel = {
  text: string;
  value: number | string;
};

export type LegendDefinitionItem = {
  value: string | number;
  color: string;
  // Optional, to create custom label like '≤50'. if label is not defined
  // then value attribute will be shown instead
  // TODO - the label.text functionality does not seem to be used. Remove? @Amit
  label?: LegendLabel | string;
  fillPattern?: 'left' | 'right';
};

export type LegendDefinition = LegendDefinitionItem[];

export enum WcsGetCoverageVersion {
  oneZeroZero = '1.0.0',
  twoZeroZero = '2.0.0',
}

export type RawDataConfiguration = {
  scale?: number;
  offset?: number;
  noData?: number;

  // WCS GetCoverage request version.
  version?: WcsGetCoverageVersion;

  // Geotiff pixel resolution, in pixels per degree lat/long
  pixelResolution?: number;

  // Remote layers might not have time dimension enabled.
  disableDateParam?: boolean;
};

// Type of vector data that the layer provides
export enum GeometryType {
  Point = 'point',
  LineString = 'linestring',
  Polygon = 'polygon',
}

export enum RasterType {
  Raster = 'raster',
}

export type HazardDataType = GeometryType | RasterType;

export type ZonalConfig = {
  // we're keeping snakecase here because that is what zonal uses

  class_properties?: string[];
};

export type ZonalOptions = {
  zones: GeoJSON;
  zone_properties?: string[];
  classes: GeoJSON;
  class_properties?: string[];
  preserve_features?: boolean;
  class_properties_delimiter?: string;
  dissolve_classes?: boolean;
  remove_features_with_no_overlap?: boolean;
  include_null_class_rows?: boolean;
  on_after_each_zone_feature?: Function;
};

// this is the row object found in the table.rows array
// of the result object returned by zonal.calculate
export type ZonalPolygonRow = {
  'stat:area': number;
  'stat:percentage': number;
  // additional dynamic properties
  // like zone:name or class:wind_speed
  [key: string]: number | string | null;
};

export type AdminLevelType = 0 | 1 | 2 | 3 | 4 | 5;

export interface ExposedPopulationDefinition {
  id: LayerKey;

  // Geojson property key to extract from WFS Response when running exposed population analysis.
  key: string;

  // GDAL calculation expression in numpy syntax. A is population and B is the selected mask.
  // https://gdal.org/programs/gdal_calc.html
  calc?: string;
}

export enum Interval {
  ONE_DAY = 'days',
  TEN_DAYS = '10-days',
  ONE_MONTH = '1-month',
  ONE_YEAR = '1-year',
}

export type FeatureTitleObject = {
  [key: string]: FeatureInfoTitle;
};

export type FeatureInfoObject = {
  [key: string]: FeatureInfoProps;
};

export class CommonLayerProps {
  id: LayerKey;

  @optional
  disableDownload?: boolean; // If true, the layer cannot be downloaded as a file.

  @optional // only optional for boundary layer
  title?: string;

  type: string;
  opacity: number;

  @optional
  dateInterval?: Interval;

  @optional
  fillPattern?: 'left' | 'right';

  @optional // only optional for boundary layer
  legend?: LegendDefinition;

  @optional // only optional for boundary layer
  legendText?: string;

  @optional // Perform population exposure analysis using this layer.
  exposure?: ExposedPopulationDefinition;

  @optional // Display layer extra details from a `markup` file
  contentPath?: string;

  @optional
  featureInfoTitle?: FeatureTitleObject;
  @optional
  featureInfoProps?: FeatureInfoObject;

  /*
  * only for layer that has grouped menu and always assigned to main layer of group (../components/Navbar/utils.ts)
  * can be set in config/{country}/prism.json by changing the LayerKey (string) into object:
    {
      "group_title": "Rainfall Anomaly" // the title of group
      "activate_all": true // if true then hide layer options and activate all layers at the same time
      "layers" : [ // layer list of layers.json to be grouped
        {
          "id": "rain_anomaly_1month",
          "label": "1-month",
          "main": true
        },
        {
          "id": "rain_anomaly_3month",
          "label": "3-month"
        },
        ...
      ]
    },
  */
  @optional
  group?: MenuGroup = undefined; // Defaulting to undefined to make sure that the group property is writable

  @optional
  validity?: Validity; // Include additional dates in the calendar based on the number provided.

  @optional
  coverageWindow?: CoverageWindow; // see docs/dates.md for explanations

  @optional
  disableAnalysis?: boolean; // Hide layer in Analysis feature
}

type LayerStyleProps = {
  fill: FillLayerSpecification['paint'];
  line: LineLayerSpecification['paint'];
};

export type DatasetLevel = {
  level: string; // Administrative boundary level.
  id: string; // Geojson property field for admin boundary id.
  // Geojson property field for admin boundary name. Defaults to the boundary
  // layer's admin_level_names for this level.
  name?: string;
};

export enum ChartType {
  Bar = 'bar',
  Line = 'line',
}

export type DatasetField = {
  key: string;
  label: string;
  fallback?: number; // If key does not exist in json response use fallback (rainfall anomaly).
  color: string;
  maxValue?: number;
  minValue?: number;
  pointRadius?: number;
};

// Built from a layer's `chart_data` (usually in shared/layers.json). `levels`
// falls back to the country's `chartLevels` in prism.json; see getRawLayers.
type DatasetProps = {
  url?: string; // Defaults to CHART_API_URL.
  levels: DatasetLevel[];
  type: ChartType;
  fields: DatasetField[]; // Dataset fields from json response.
};

// define some "branded" nominal types so that the TS compiler will
// complain if we try to mix different types of strings.
// See https://github.com/microsoft/TypeScript/wiki/FAQ#can-i-make-a-type-alias-nominal
export type AdminCodeString = string & { 'an adminCode string': {} };
export type AdminLevelNameString = string & {
  'an adminLevelName string': {};
};
export type FilePath = string & { 'a path to a file': {} };

export class BoundaryLayerProps extends CommonLayerProps {
  type: 'boundary' = 'boundary';
  path: FilePath; // path to admin_boundries.json file - web or local.
  adminCode: AdminCodeString; // same value as last item in adminLevelCodes below
  adminLevelCodes: AdminCodeString[]; // Ordered as below
  adminLevelNames: AdminLevelNameString[]; // Ordered (Admin1, Admin2, ...)
  adminLevelLocalNames: AdminLevelNameString[]; // Same as above, local to country
  styles: LayerStyleProps; // Maplibre line and fill properties.,

  @optional
  format?: 'pmtiles' | 'geojson' = 'geojson';

  @optional
  zonesPath: FilePath; // path to admin_boundries.parquet file in S3

  @optional
  simplifyTolerance?: number; // optional geometry simplification for analysis stats (only an option when zonesPath provided)

  @optional
  layerName?: string;

  @optional
  hideInGoTo?: boolean | undefined;

  // Minimum zoom level to display the boundary.
  // Note that the layer is still loaded, but not displayed.
  @optional
  minZoom?: number;

  // Maximum zoom level to display the boundary.
  // Note that the layer is still loaded, but not displayed above this zoom.
  @optional
  maxZoom?: number;

  /** URL template for per-language admin name sidecar JSON ({lang} placeholder). */
  @optional
  translationsPath?: string;
}

export enum DataType {
  Date = 'date',
  Text = 'text',
  Number = 'number',
  LabelMapping = 'labelMapping',
}

export enum FeatureInfoVisibility {
  Always = 'always', // Default
  IfDefined = 'if-defined',
}

type PopupMetaDataKeys = keyof PopupMetaData;

export interface FeatureInfoTitle {
  type: DataType;
  template: string;
  labelMap?: { [key: string]: string };
  visibility?: FeatureInfoVisibility;
}

export interface FeatureInfoProps {
  type: DataType;
  dataTitle: string;
  labelMap?: { [key: string]: string };
  metadata?: PopupMetaDataKeys;
  visibility?: FeatureInfoVisibility;
}

export enum DatesPropagation {
  DAYS = 'days',
  DEKAD = 'dekad',
  SEASON = 'season',
}

export type ValidityPeriod = {
  start_date_field: string; // name of the attribute to use for start date

  end_date_field: string; // name of the attribute to use for end date
};

export type SeasonBoundsConfig = {
  start: string;
  end: string;
};

export type SeasonBounds = {
  start: Date;
  end: Date;
};

export type Validity = {
  mode: DatesPropagation; // Propagation mode for dates.
  backward?: number; // Number of days/dekades backward.
  forward?: number; // Number of days/dekades forward.
  seasons?: SeasonBoundsConfig[];
};

export type CoverageWindow = {
  mode: DatesPropagation;
  backward?: number; // Number of days/dekades backward.
  forward?: number; // Number of days/dekades forward.
  seasons?: SeasonBoundsConfig[];
};

export class WMSLayerProps extends CommonLayerProps {
  type: 'wms' = 'wms';
  baseUrl: string;
  serverLayerName: string;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  @optional
  additionalQueryParams?: { [key: string]: string };

  @optional
  wcsConfig?: RawDataConfiguration;

  @optional // If included, we infer the layer is a vector layer.
  geometry?: GeometryType;

  @optional // If included, zonal statistics configuration, including which property to use for classes
  zonal?: ZonalConfig;

  @optional
  chartData?: DatasetProps; // If included, on a click event, prism will display data from the selected boundary.

  @optional
  areaExposedValues?: { label: string; value: string | number }[];

  @optional
  thresholdValues?: { label: string; value: string | number }[];

  @optional
  startDate?: string; // limit the date range for the layer
}

export class CogLayerProps extends CommonLayerProps {
  type: 'cog' = 'cog';

  /**
   * Direct public COG URL (CORS-open). When set, skips STAC/presign/proxy and
   * renders this file with deck.gl. Mutually exclusive with collection-based lookup.
   */
  @optional
  path?: string;

  /**
   * STAC collection ID used to look up COG assets via the /cog_presigned_url
   * endpoint. Matches the server_layer_name of the equivalent WMS layer.
   * Required when `path` is not set.
   */
  @optional
  collection?: string;

  /**
   * The WMS server_layer_name for the equivalent layer — used solely so that
   * the existing date-availability machinery (GetCapabilities) can discover
   * which dates are available in the timeline. Set to the same value as
   * `collection` unless the WMS name differs from the STAC collection ID.
   * Required (exactly one of `serverLayerName` or `stacApiUrl`) when `path`
   * is not set.
   */
  @optional
  serverLayerName?: string;

  /**
   * Base URL of a STAC API (with a /search endpoint) to read available dates
   * from, for collections with no WMS equivalent (e.g. public source.coop
   * datasets). Also used to look up items when `publicAssets` is set.
   * Exactly one of `serverLayerName` or `stacApiUrl` must be set.
   */
  @optional
  stacApiUrl?: string;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  @optional
  band?: string; // STAC asset key / band name to fetch

  /**
   * Set when the collection's assets are public and CORS-enabled (e.g.
   * source.coop). Items are then looked up directly in `stacApiUrl` and
   * fetched by the browser, skipping the /cog_presigned_url endpoint.
   */
  @optional
  publicAssets?: boolean;

  @optional
  chartData?: DatasetProps;

  @optional
  startDate?: string;

  @optional
  wcsConfig?: {
    scale?: number;
    offset?: number;
    noData?: number | number[];
    /** Linear blend between legend colors (continuous ramps like FTW density). */
    interpolate?: boolean;
    /**
     * Optional same-grid mask COG (e.g. FTW confidence). Pixels where the mask
     * value is nodata (255) or below the threshold are treated as transparent.
     */
    maskPath?: string;
    /**
     * FTW Explorer confidence percent (0–100). Converted to the uint8 mask
     * cutoff via `ftwConfidenceMaskMin`.
     */
    confidenceThreshold?: number;
  };

  /** Hide deck.gl tiles above this zoom (e.g. hand off to vector at z11). */
  @optional
  maxZoom?: number;

  @optional
  minZoom?: number;

  /** When true, mask pixels outside the deployment country outline. */
  @optional
  clipToDeployment?: boolean;
}

enum AggregationOptions {
  PIXEL = 'pixel',
  GEOJSON = 'geojson',
}

export class CompositeLayerProps extends CommonLayerProps {
  type: 'composite' = 'composite';
  period: 'monthly' | 'seasonal';
  baseUrl: string;

  @makeRequired
  declare title: string;

  inputLayers: {
    id: LayerType['type'];
    importance: number;
    interval: Interval;
    key: [string, string];
    aggregation: 'average' | 'last_dekad';
    invert?: boolean | undefined;
  }[];

  aggregation: AggregationOptions;
  dateLayer: LayerKey; // layer to use to get dates from
  startDate: string;

  @optional
  endDate?: string;

  // @optional
  // expectedDataLagDays?: number;
  @optional
  aggregateBy?: 'mean' | 'median' | 'max';
  @optional
  aggregationBoundaryPath?: string;
  @optional
  adminCode?: number;
}

export class StaticRasterLayerProps extends CommonLayerProps {
  type: 'static_raster' = 'static_raster';
  baseUrl: string;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  minZoom: number;

  maxZoom: number;

  @optional
  dates?: string[];
}

export enum DataFieldType {
  NUMBER = 'number',
  TEXT = 'text',
}

export class AdminLevelDataLayerProps extends CommonLayerProps {
  type: 'admin_level_data' = 'admin_level_data';
  path: string;

  @optional
  dates?: string[];

  @optional
  validityPeriod?: ValidityPeriod;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  @makeRequired
  adminCode: string;

  @makeRequired
  adminLevel: number;

  @makeRequired
  dataField: string;

  @optional // An additional label to display in Tooltips for the dataField or custom displaySource
  dataLabel?: string;

  @optional // if legend_label, uses the label from legend to display in feature info. if not, uses dataField
  displaySource?: 'legend_label' | 'data_field';

  @optional
  boundary?: LayerKey;

  @optional
  fallbackLayerKeys?: string[];

  @optional
  requestBody?: { [key: string]: string }; // JSON body request params
}

export class StatsApi {
  @optional
  url?: string;

  zonesUrl: string;
  groupBy: string;
}

export { AggregationOperations };

export const units: Partial<Record<AggregationOperations | string, string>> = {
  intersect_percentage: '%',
  stats_intersect_area: 'km²',
};

export const aggregationOperationsToDisplay: Record<
  AggregationOperations,
  string
> = {
  [AggregationOperations.Max]: 'Max',
  [AggregationOperations.Mean]: 'Mean',
  [AggregationOperations.Median]: 'Median',
  [AggregationOperations.Min]: 'Min',
  [AggregationOperations.Sum]: 'Sum',
  [AggregationOperations['Area exposed']]: 'Percent of area exposed',
};

export enum ExposureOperator {
  LOWER_THAN = '<',
  LOWER_THAN_EQUAL = '<=',
  EQUAL = '=',
  GREATER_THAN = '>',
  GREATER_THAN_EQUAL = '>=',
}

export interface ExposureValue {
  operator: ExposureOperator;
  value: string;
}

export enum PolygonalAggregationOperations {
  Area = 'area',
  Percentage = 'percentage',
}

export type AllAggregationOperations =
  | AggregationOperations
  | PolygonalAggregationOperations
  | 'stats_intersect_area';

export type ThresholdDefinition = { below?: number; above?: number };

export class ImpactLayerProps extends CommonLayerProps {
  type: 'impact' = 'impact';

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  hazardLayer: LayerKey; // not all layers supported here, just WMS layers
  baselineLayer: LayerKey; // not all layers supported here, just NSO layers. Maybe an advanced way to type this?
  threshold: ThresholdDefinition;

  // defaults to 'median'
  @optional
  operation?: AggregationOperations;

  @optional
  api?: StatsApi;
}

// Fetch and transform data to match PointDataLayer format.
export enum PointDataLoader {
  EWS = 'ews',
  ACLED = 'acled',
  GOOGLE_FLOOD = 'google_flood',
}

export class PointDataLayerProps extends CommonLayerProps {
  type: 'point_data' = 'point_data';
  data: string;

  @makeRequired
  dataField: string;

  @optional // An additional label to display in Tooltips for the dataField or custom displaySource
  dataLabel?: string;

  @optional // if legend_label, uses the label from legend to display in feature info. if not, uses dataField
  displaySource?: 'legend_label' | 'data_field';

  // URL to fetch all possible dates from
  @optional
  dateUrl?: string;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  @optional
  hexDisplay?: boolean; // display data in hexagon grid

  @optional
  fallbackData?: string;

  @optional
  additionalQueryParams?: { [key: string]: string | { [key: string]: string } };

  @optional
  declare featureInfoProps?: FeatureInfoObject;

  @optional
  adminLevelDisplay?: AdminLevelDisplayType;

  @optional
  boundary?: LayerKey;

  @optional
  loader?: PointDataLoader;

  @optional
  authRequired: boolean = false;

  @optional
  dataFieldType?: DataFieldType = DataFieldType.NUMBER;

  @optional
  detailUrl?: string;

  @optional
  iconShape?: 'point' | 'square' | 'triangle' | 'diamond';
}

export type PmtilesVectorSourceLayerStyle = {
  name: string;
  fill?: FillLayerSpecification['paint'];
  line?: LineLayerSpecification['paint'];
};

export class PmtilesVectorLayerProps extends CommonLayerProps {
  type: 'pmtiles_vector' = 'pmtiles_vector';
  path: FilePath;
  sourceLayers: PmtilesVectorSourceLayerStyle[];

  @optional
  minZoom?: number;

  /** When true, hide features outside the deployment country (MapLibre within filter). */
  @optional
  clipToDeployment?: boolean;

  /** Optional MapLibre feature filter applied to every source layer. */
  @optional
  filter?: FilterSpecification;

  /**
   * FTW Explorer confidence percent (0–100). When set, builds the vector
   * filter via `ftwConfidenceFilter` (overrides `filter`).
   */
  @optional
  confidenceThreshold?: number;

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;
}

export class GeojsonDataLayerProps extends CommonLayerProps {
  type: 'geojson_polygon' = 'geojson_polygon';
  data: string;

  @makeRequired
  dataField: string;

  @optional // if legend_label, uses the label from legend to display in feature info. if not, uses dataField
  displaySource?: 'legend_label' | 'data_field';

  @makeRequired
  declare title: string;

  @makeRequired
  declare legend: LegendDefinition;

  @makeRequired
  declare legendText: string;

  @optional
  additionalQueryParams?: { [key: string]: string | { [key: string]: string } };
}

export type RequiredKeys<T> = {
  [k in keyof T]: undefined extends T[k] ? never : k;
}[keyof T];

// Get the type of a union based on the value (V) and lookup field (K)
export type DiscriminateUnion<T, K extends keyof T, V extends T[K]> =
  T extends Record<K, V> ? T : never;

export type LayersMap = {
  [key in LayerKey]: LayerType;
};

export interface LayersCategoryType {
  title: string;
  layers: LayerType[];
  tables: TableType[];
}

export interface MenuItemType {
  title: string;
  icon: string;
  layersCategories: LayersCategoryType[];
}

export type PanelItem = {
  panel?: Panel;
  label: string;
  icon: React.ReactNode;
  children?: PanelItem[];
  reportIndex?: number;
  reportPath?: string;
  isDraft?: boolean;
  dividerBefore?: boolean;
};

export enum Panel {
  None = 'none',
  Layers = 'layers',
  Charts = 'charts',
  Dashboard = 'dashboard',
  Analysis = 'analysis',
  Tables = 'tables',
  AnticipatoryActionDrought = 'anticipatory_action_drought',
  AnticipatoryActionStorm = 'anticipatory_action_storm',
  AnticipatoryActionFlood = 'anticipatory_action_flood',
  Alerts = 'alerts',
}

export type LeftPanelState = {
  tabValue: Panel;
  panelSize: PanelSize;
};

// these "nominal" types help clarify what type of date we have
// around the code base, as they are incompatible.
// The second part of the type (after &) is discarded by the
// typescript compiler, so there is no runtime impact.
// refer to docs/dates.md for conceptual explanations
export type SelectedDateTimestamp = number & { SelectedDateTimestamp: {} };
export type ReferenceDateTimestamp = number & { ReferenceDateTimestamp: {} };
export type QueryDateTimestamp = number & { QueryDateTimestamp: {} };
export type DisplayDateTimestamp = number & { DisplayDateTimestamp: {} };
export type CoverageStartDateTimestamp = number & {
  CoverageStartDateTimestamp: {};
};
export type CoverageEndDateTimestamp = number & {
  CoverageEndDateTimestamp: {};
};
export type ValidityStartDateTimestamp = number & {
  ValidityStartDateTimestamp: {};
};
export type ValidityEndDateTimestamp = number & {
  ValidityEndDateTimestamp: {};
};

export type DateItem = {
  displayDate: DisplayDateTimestamp; // Date that will be rendered in the calendar.
  queryDate: QueryDateTimestamp; // Date that will be used in the WMS request.
  // start and end dates of the date range.
  startDate?: CoverageStartDateTimestamp;
  endDate?: CoverageEndDateTimestamp;
};

export type AvailableDates = {
  [key in
    | WMSLayerProps['serverLayerName']
    | NonNullable<CogLayerProps['serverLayerName']>
    | PointDataLayerProps['id']]: DateItem[];
};

export interface WfsRequestParams {
  url: string;
  layer_name: string;
  time?: string;
  key: string;
}

export interface ChartConfig {
  type: string;
  category: string;
  minValue?: number;
  maxValue?: number;
  stacked?: boolean;
  exclude?: string[];
  data?: string;
  transpose?: boolean;
  fill?: boolean;
  displayLegend?: boolean;
  colors?: string[]; // Array of hex codes.
}

export interface ReportLegendDefinitionItem {
  title: string;
  color: string;
  border?: string;
}

export interface ReportLegendDefinition {
  title: string;
  items: ReportLegendDefinitionItem[];
}

export class ReportType {
  id: ReportKey;
  layerId: LayerKey;
  title: string;
  publicationDateLabel: string;

  @optional
  subText?: string;

  areasLegendDefinition: ReportLegendDefinition;
  typeLegendDefinition: ReportLegendDefinition;

  @optional
  mapFooterText?: string;

  @optional
  mapFooterSubText?: string;

  @optional
  tableName?: string;

  @optional
  signatureText?: string;
}

export class TableType {
  id: TableKey;
  title: string;
  table: string;
  legendText: string;

  @optional
  chart?: ChartConfig;
}

// used for timeline items in date selector
export type DateRangeType = {
  value: number;
  label: string;
  month: string;
  isFirstDay: boolean;
  date: string;
};

export interface FeatureInfoType {
  bbox: number[];
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RequestFeatureInfo extends FeatureInfoType {
  service: string;
  request: string;
  version: string;
  exceptions: string;
  infoFormat: string;
  layers: string;
  srs: string;
  queryLayers: string;
  featureCount: number;
  format: string;
  styles: string;
}

type AdminLevelDisplayType = {
  adminCode: string;
};

export type PointData = {
  lat: number;
  lon: number;
  date?: number; // in unix time.
  [key: string]: any;
};

export type PointLayerData = FeatureCollection;
export type GeojsonLayerData = FeatureCollection;

export interface BaseLayer {
  name: string;
  dates: number[];
}

export interface PathLayer extends BaseLayer {
  path: string;
  validityPeriod: ValidityPeriod;
}

export type UserAuth = {
  username: string;
  password: string;
};

export enum PanelSize {
  auto = '',
  folded = '0vw',
  medium = '425px',
  large = '1000px',
  xlarge = '1400px',
  full = '100%',
}

export type MapEventWrapFunctionProps<T> = {
  dispatch: Dispatch;
  layer: T;
  t: TFunction;
};

export type MapEventWrapFunction<T> = (
  props: MapEventWrapFunctionProps<T>,
) => (evt: MapLayerMouseEvent) => void;

export enum AnticipatoryAction {
  storm = 'anticipatory_action_storm',
  drought = 'anticipatory_action_drought',
  flood = 'anticipatory_action_flood',
}

export class AnticipatoryActionLayerProps extends CommonLayerProps {
  type: AnticipatoryAction = AnticipatoryAction.drought;

  @makeRequired
  declare title: string;
}

export {
  ChartHeight,
  ChartLatestPeriod,
  DashboardElementType,
  DashboardMapPosition,
  DashboardMode,
} from '../dashboardConfig/dashboardEnums';
export type {
  Dashboard,
  DashboardChartConfig,
  DashboardElements,
  DashboardMapConfig,
  DashboardTableConfig,
  DashboardTextConfig,
} from '../dashboardConfig/schema';
