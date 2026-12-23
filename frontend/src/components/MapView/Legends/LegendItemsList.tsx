import { List } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import {
  AnticipatoryAction,
  LayerType,
  SelectedDateTimestamp,
} from 'config/types';
import { AALayerIds } from 'config/utils';
import {
  analysisResultOpacitySelector,
  analysisResultSelector,
  invertedColorsSelector,
  isAnalysisLayerActiveSelector,
} from 'context/analysisResultStateSlice';
import { useSafeTranslation } from 'i18n';
import { createGetLegendGraphicUrl } from 'prism-common';
import React, { useCallback, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { BaselineLayerResult } from 'utils/analysis-utils';
import useLayers from 'utils/layers-utils';
import { getLayersCoverageMap } from 'utils/server-utils';
import { useMapState } from 'utils/useMapState';

import AALegend from '../LeftPanel/AnticipatoryActionPanel/AALegend';
import LegendImpactResult from './LegendImpactResult';
import LegendItem, { DateCoverage } from './LegendItem';
import { invertLegendColors } from './utils';

interface LegendItemsListProps {
  forPrinting?: boolean;
  listSx?: SxProps<Theme>;
  showDescription?: boolean;
  overrideLayers?: LayerType[];
  /** WMS GetLegendGraphic DPI for server-side export (e.g. 192 for DPR 2). */
  legendGraphicDpi?: number;
}

function LegendItemsList({
  listSx,
  forPrinting = false,
  showDescription = true,
  overrideLayers,
  legendGraphicDpi,
}: LegendItemsListProps) {
  const { t } = useSafeTranslation();
  const isAnalysisLayerActive = useSelector(isAnalysisLayerActiveSelector);
  const analysisResult = useSelector(analysisResultSelector);
  const invertedColorsForAnalysis = useSelector(invertedColorsSelector);
  const analysisLayerOpacity = useSelector(analysisResultOpacitySelector);
  // Use the instance-scoped date range so that dashboard maps (each with their
  // own selected date) compute coverage for the correct date, not the global map's.
  const { dateRange } = useMapState();
  const {
    selectedLayers: globalMapLayers,
    adminBoundariesExtent,
    selectedLayersWithDateSupport,
  } = useLayers();

  const selectedLayers =
    overrideLayers && overrideLayers.length > 0
      ? overrideLayers
      : globalMapLayers;

  // Create a mapping of layer id to date coverage for the current selected date
  const layerCoverageMap = useMemo(
    (): Record<string, DateCoverage> =>
      getLayersCoverageMap(
        selectedLayersWithDateSupport,
        dateRange.startDate as SelectedDateTimestamp,
      ),
    [dateRange.startDate, selectedLayersWithDateSupport],
  );

  const AALayerInUrl = useMemo(
    () =>
      selectedLayers.find(x => AALayerIds.includes(x.id as AnticipatoryAction)),
    [selectedLayers],
  );

  // If legend array is empty, we fetch from remote server the legend as GetLegendGraphic request.
  const getLayerLegendUrl = useCallback(
    (layer: LayerType) =>
      layer.type === 'wms' && layer.legend.length === 0
        ? createGetLegendGraphicUrl({
            base: layer.baseUrl,
            layer: layer.serverLayerName,
            dpi: legendGraphicDpi,
          })
        : undefined,
    [legendGraphicDpi],
  );

  // memoized values from selectors
  const featureCollection = useMemo(
    () => analysisResult?.featureCollection,
    [analysisResult],
  );

  const hasData = useMemo(
    () =>
      featureCollection?.features
        ? featureCollection.features.length > 0
        : false,
    [featureCollection],
  );

  const renderedLegendImpactResult = useMemo(() => {
    if (!(analysisResult instanceof BaselineLayerResult)) {
      return null;
    }
    const baselineLayer = analysisResult.getBaselineLayer();
    const hazardLayer = analysisResult.getHazardLayer();
    return (
      <LegendImpactResult
        legendText={
          baselineLayer.legendText
            ? baselineLayer.legendText
            : hazardLayer.legendText
        }
        thresholdBelow={analysisResult.threshold.below}
        thresholdAbove={analysisResult.threshold.above}
      />
    );
  }, [analysisResult]);

  // add analysis legend item if layer is active and analysis result exists
  const analysisLegendItem = useMemo(() => {
    // Hide analysis while an AA module is active (same as hazard layers).
    if (!isAnalysisLayerActive || !hasData || AALayerInUrl) {
      return [];
    }
    return [
      <LegendItem
        id="analysis"
        type="analysis"
        key={analysisResult?.key ?? Date.now()}
        legend={
          invertedColorsForAnalysis
            ? invertLegendColors(analysisResult?.legend || [])
            : analysisResult?.legend
        }
        title={analysisResult?.getTitle(t)}
        opacity={analysisLayerOpacity}
        forPrinting={forPrinting}
        showDescription={showDescription}
        dateCoverage={{
          startDate: analysisResult?.coverageStartDate,
          endDate: analysisResult?.coverageEndDate,
        }}
      >
        {renderedLegendImpactResult}
      </LegendItem>,
    ];
  }, [
    isAnalysisLayerActive,
    hasData,
    AALayerInUrl,
    analysisResult,
    invertedColorsForAnalysis,
    t,
    analysisLayerOpacity,
    forPrinting,
    showDescription,
    renderedLegendImpactResult,
  ]);

  const layersLegendItems = useMemo(
    () =>
      selectedLayers.map(layer => {
        if (!layer.legend || !layer.legendText) {
          // this layer doesn't have a legend (likely boundary), so lets ignore.
          return null;
        }
        const hexDisplay = layer.type === 'point_data' && layer.hexDisplay;
        return (
          <LegendItem
            key={layer.id}
            id={layer.id}
            title={layer.title ? t(layer.title) : undefined}
            legend={layer.legend}
            legendUrl={getLayerLegendUrl(layer)}
            // Hack to use fill opacity for hexDisplay layers
            type={hexDisplay ? 'composite' : layer.type}
            opacity={layer.opacity}
            fillPattern={layer.fillPattern}
            extent={adminBoundariesExtent}
            forPrinting={forPrinting}
            showDescription={showDescription}
            dateCoverage={layerCoverageMap[layer.id]}
            interpolate={
              layer.type === 'cog' && Boolean(layer.wcsConfig?.interpolate)
            }
          >
            {t(layer.legendText)}
          </LegendItem>
        );
      }),
    [
      selectedLayers,
      t,
      getLayerLegendUrl,
      adminBoundariesExtent,
      forPrinting,
      showDescription,
      layerCoverageMap,
    ],
  );

  const legendItems = useMemo(() => {
    const AALegends = AALayerInUrl
      ? [
          <AALegend
            key="AA"
            forPrinting={forPrinting}
            showDescription={showDescription}
          />,
        ]
      : [];
    return [...AALegends, ...layersLegendItems, ...analysisLegendItem].filter(
      (x): x is React.JSX.Element => x !== null,
    );
  }, [
    AALayerInUrl,
    analysisLegendItem,
    forPrinting,
    layersLegendItems,
    showDescription,
  ]);

  if (forPrinting) {
    return <div>{legendItems}</div>;
  }

  return (
    <List disablePadding sx={listSx}>
      {legendItems}
    </List>
  );
}

export default LegendItemsList;
