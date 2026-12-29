import {
  AdminLevelType,
  BoundaryLayerProps,
  DatasetLevel,
  WMSLayerProps,
} from 'config/types';
import {
  getBoundaryLayerSingleton,
  getDisplayBoundaryLayers,
} from 'config/utils';
import type { AdminNameDict } from 'context/adminNameTranslationStateSlice';
import { AdminBoundaryParams, EWSParams } from 'context/datasetStateSlice';
import { CHART_API_URL } from 'utils/constants';

import { localizeName, usesAdminNameSidecar } from './admin-name-utils';
import { GoogleFloodParams } from './google-flood-utils';
import {
  getDeepestAnalysisBoundaryLayer,
  getEffectiveMultiCountry,
} from './universal-country-admin';
import {
  isUniversalDeployment,
  resolveChartBoundaryProperty,
} from './universal-utils';

const multiCountry = getEffectiveMultiCountry();
// Universal deployments use the same boundary layer structure as multiCountry (adm0 included),
// so name lookups must use the level index directly without subtracting 1.
const isUniversal = isUniversalDeployment();
const boundaryLayer = getDeepestAnalysisBoundaryLayer();

export function getAdminLevelLayer(
  adminLevel: AdminLevelType = 1,
): BoundaryLayerProps {
  const boundaryLayers = getDisplayBoundaryLayers();
  return (
    boundaryLayers.find(layer => layer.adminLevelNames.length === adminLevel) ||
    boundaryLayers[0]
  );
}

export function getAdminNameProperty(adminLevel: AdminLevelType = 1): string {
  const { adminLevelNames } = getBoundaryLayerSingleton();
  return adminLevelNames[adminLevel - 1];
}

export function getLowestAdminLevelName(): string {
  const { adminLevelNames } = getBoundaryLayerSingleton();
  return adminLevelNames[adminLevelNames.length - 1];
}

// get the total number of admin levels available
// if this returns 3 than means we have Admin 1, Admin 2 and Admin 3 available
export function getAdminLevelCount(): number {
  return Math.max(
    ...getDisplayBoundaryLayers().map(layer => layer.adminLevelNames.length),
  );
}

// Returns the lowest admin boundary level from chartData (latest element from levels array).
const getLowestLevelBoundaryId = (levels: DatasetLevel[]): string =>
  levels[levels.length - 1].id;

// Creates the AdminBoundaryParams object used to display administrative boundary information within chart component.
export const getChartAdminBoundaryParams = (
  layer: WMSLayerProps,
  properties: { [key: string]: any },
  adminNameDict?: AdminNameDict,
): AdminBoundaryParams => {
  const { chartData } = layer;
  // COG layers have no server_layer_name; the chart request only uses it to
  // pick the HDC `vam` parameter, which defaults to rainfall.
  const serverLayerName = layer.serverLayerName ?? '';
  const { adminLevelNames, adminLevelLocalNames } = boundaryLayer;

  const { levels, url: chartUrl, fields: datasetFields } = chartData!;

  // Take in chart url if provided, otherwise use default CHART_API_URL
  const url = chartUrl || CHART_API_URL;

  // In multiCountry and universal deployments the boundary layer includes adm0,
  // so the chart level index maps directly (offset = 0). Single-country deployments
  // start their boundary codes at adm1, so we subtract 1 to align them.
  const levelOffset = multiCountry || isUniversal ? 0 : 1;

  // TODO - why not reduce this by level directly?
  const boundaryProps = levels.reduce((obj, item) => {
    const nameIndex = Number(item.level) - levelOffset;
    const englishName =
      (item.name && resolveChartBoundaryProperty(properties, item.name)) ||
      properties[adminLevelNames[nameIndex]];

    return {
      ...obj,
      [item.id]: {
        code: resolveChartBoundaryProperty(properties, item.id),
        level: item.level,
        name: englishName,
        localName: usesAdminNameSidecar(boundaryLayer)
          ? localizeName(englishName ?? '', adminNameDict)
          : properties[adminLevelLocalNames[nameIndex]],
      },
    };
  }, {});

  const adminBoundaryParams: AdminBoundaryParams = {
    boundaryProps,
    serverLayerName,
    url,
    datasetFields,
    id: getLowestLevelBoundaryId(levels),
  };

  return adminBoundaryParams;
};

export const isAdminBoundary = (
  params: AdminBoundaryParams | EWSParams | GoogleFloodParams,
): params is AdminBoundaryParams =>
  (params as AdminBoundaryParams).id !== undefined;
