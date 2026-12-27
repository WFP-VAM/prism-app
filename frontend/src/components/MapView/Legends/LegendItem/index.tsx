import { Close, Opacity, SwapVert } from '@mui/icons-material';
import {
  Box,
  Divider,
  Grid,
  IconButton,
  ListItem,
  Paper,
  Popover,
  Slider,
  Tooltip,
  Typography,
} from '@mui/material';
import { Extent } from 'components/MapView/Layers/raster-utils';
import LayerDownloadOptions from 'components/MapView/LeftPanel/layersPanel/MenuItem/MenuSwitch/SwitchItem/LayerDownloadOptions';
import { toggleRemoveLayer } from 'components/MapView/LeftPanel/layersPanel/MenuItem/MenuSwitch/SwitchItem/utils';
import AnalysisDownloadButton from 'components/MapView/Legends//AnalysisDownloadButton';
import ColorIndicator from 'components/MapView/Legends/ColorIndicator';
import LayerContentPreview from 'components/MapView/Legends/layerContentPreview';
import {
  legendBodyTextSx,
  legendCoverageTextSx,
  legendGradientSx,
  legendItemActionsSx,
  legendItemPaperSx,
  legendOpacitySliderSx,
} from 'components/MapView/Legends/legendStyles';
import { getLegendItemLabel } from 'components/MapView/utils';
import {
  LayerType,
  LegendDefinitionItem,
  Panel,
  PointDataLayerProps,
} from 'config/types';
import {
  analysisLayerInvertColors,
  clearAnalysisResult,
  setIsMapLayerActive,
} from 'context/analysisResultStateSlice';
import { dashboardModeSelector } from 'context/dashboardStateSlice';
import { clearDataset } from 'context/datasetStateSlice';
import { leftPanelTabValueSelector } from 'context/leftPanelStateSlice';
import { useSafeTranslation } from 'i18n';
import { lightGrey } from 'muiTheme';
import React, {
  memo,
  PropsWithChildren,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { formatCoverageRange } from 'utils/date-utils';
import { useDateLocale } from 'utils/dateLocale';
import { DateFormat } from 'utils/name-utils';
import { getUrlKey, useUrlHistory } from 'utils/url-utils';
import { useMapState } from 'utils/useMapState';
import { useOpacityState } from 'utils/useOpacityState';

import LegendMarkdown from '../LegendMarkdown';
import LoadingBar from '../LoadingBar';

// Children here is legendText
const LegendItem = memo(
  ({
    id,
    title,
    legend,
    type,
    opacity: initialOpacity,
    children,
    legendUrl,
    fillPattern,
    extent,
    forPrinting = false,
    showDescription = true,
    dateCoverage,
    interpolate = false,
  }: LegendItemProps) => {
    const dispatch = useDispatch();
    const {
      actions: { addLayer, removeLayer },
      layers,
      ...mapState
    } = useMapState();
    const { removeLayerFromUrl } = useUrlHistory();
    const map = mapState.maplibreMap();
    const [opacityEl, setOpacityEl] = useState<HTMLButtonElement | null>(null);
    const opacityState = useOpacityState();
    const opacityFromState = useSelector(
      opacityState.getOpacitySelector(id as string),
    );
    const tabValue = useSelector(leftPanelTabValueSelector);
    const dashboardMode = useSelector(dashboardModeSelector);

    // Use opacity from state if available, otherwise fall back to the initial opacity
    const opacity =
      opacityFromState !== undefined ? opacityFromState : initialOpacity;
    const isAnalysis = type === 'analysis';

    const canShowRemoveButton =
      tabValue !== Panel.Dashboard || dashboardMode === 'edit';

    useEffect(() => {
      if (opacityFromState !== undefined || !map) {
        return;
      }

      opacityState.setOpacity({
        map,
        value: initialOpacity || 0.8, // Better default than 0 for dashboard context
        layerId: id,
        layerType: type,
      });
    }, [
      id,
      initialOpacity,
      map,
      opacityFromState,
      type,
      opacityState,
      mapState.isGlobalMap,
    ]);

    const { t } = useSafeTranslation();
    const dateLocale = useDateLocale();

    const openOpacity = (event: React.MouseEvent<HTMLButtonElement>) => {
      setOpacityEl(event.currentTarget);
    };

    const closeOpacity = () => {
      setOpacityEl(null);
    };

    const open = Boolean(opacityEl);
    const opacityId = open ? 'opacity-popover' : undefined;

    const layer = useMemo(() => layers.find(l => l.id === id), [id, layers]);

    const renderedOpacitySlider = useMemo(
      () => (
        <Box
          sx={legendOpacitySliderSx.box}
          style={{
            paddingLeft: 2,
            paddingRight: 2,
            display: 'flex',
          }}
        >
          <Typography sx={legendOpacitySliderSx.text}>
            {`${Math.round((opacity || 0) * 100)}%`}
          </Typography>
          <Slider
            value={opacity}
            step={0.01}
            min={0}
            max={1}
            aria-labelledby="opacity-slider"
            sx={legendOpacitySliderSx.root}
            slotProps={{
              thumb: { sx: legendOpacitySliderSx.thumb },
            }}
            onChange={(_e, newValue) =>
              opacityState.setOpacity({
                map,
                value: newValue as number,
                layerId: id,
                layerType: type,
              })
            }
          />
        </Box>
      ),
      [opacityState, id, map, opacity, type],
    );

    const layerDownloadOptions = useMemo(
      () =>
        layer ? (
          <LayerDownloadOptions
            layerId={layer.id}
            extent={extent}
            selected
            size="small"
          />
        ) : null,
      [layer, extent],
    );

    const remove = useCallback(() => {
      if (isAnalysis) {
        // In dashboard mode, just toggle layer visibility instead of clearing analysis
        if (tabValue === Panel.Dashboard) {
          dispatch(setIsMapLayerActive(false));
        } else {
          dispatch(clearAnalysisResult());
        }
      }
      if (layer) {
        // clear previous table dataset loaded first
        // to close the dataseries and thus close chart
        dispatch(clearDataset());
        const urlLayerKey = getUrlKey(layer);
        toggleRemoveLayer(
          layer,
          map,
          urlLayerKey,
          removeLayer,
          removeLayerFromUrl,
          addLayer,
        );
      }
    }, [
      isAnalysis,
      layer,
      dispatch,
      map,
      removeLayerFromUrl,
      addLayer,
      removeLayer,
      tabValue,
    ]);

    const getColorIndicatorKey = useCallback(
      (item: LegendDefinitionItem) =>
        item.value ||
        (typeof item.label === 'string' ? item?.label : item?.label?.text),
      [],
    );

    const renderedGradientLegend = useMemo(() => {
      if (!interpolate || !legend || legend.length < 2) {
        return null;
      }
      const first = legend[0]!;
      const last = legend[legend.length - 1]!;
      const gradient = legend.map(item => item.color).join(', ');
      return (
        <Box sx={legendGradientSx.root}>
          <Box
            sx={legendGradientSx.bar}
            style={{
              opacity: opacity as number,
              backgroundImage: `linear-gradient(to right, ${gradient})`,
            }}
          />
          <Box sx={legendGradientSx.labels}>
            <Typography variant="caption" color="textSecondary">
              {getLegendItemLabel(t, first)}
            </Typography>
            <Typography variant="caption" color="textSecondary">
              {getLegendItemLabel(t, last)}
            </Typography>
          </Box>
        </Box>
      );
    }, [interpolate, legend, opacity, t]);

    const renderedLegendDefinitionItems = useMemo(
      () =>
        legend?.map((item: LegendDefinitionItem) => (
          <ColorIndicator
            key={getColorIndicatorKey(item)}
            value={getLegendItemLabel(t, item)}
            color={item.color as string}
            opacity={opacity as number}
            fillPattern={fillPattern || item.fillPattern}
            iconShape={
              type === 'point_data' && (layer as PointDataLayerProps)?.iconShape
                ? (layer as PointDataLayerProps).iconShape
                : undefined
            }
          />
        )),
      [fillPattern, getColorIndicatorKey, legend, opacity, t, type, layer],
    );

    const renderedLegendUrl = useMemo(() => {
      if (legendUrl) {
        return <img src={legendUrl} alt={title} />;
      }
      if (renderedGradientLegend) {
        return renderedGradientLegend;
      }
      return renderedLegendDefinitionItems;
    }, [
      legendUrl,
      renderedGradientLegend,
      renderedLegendDefinitionItems,
      title,
    ]);

    const renderedLegend = useMemo(() => {
      if (!legend) {
        return null;
      }
      return <Grid>{renderedLegendUrl}</Grid>;
    }, [legend, renderedLegendUrl]);

    const renderedChildren = useMemo(() => {
      if (!children) {
        return null;
      }
      return (
        <Grid>
          {typeof children === 'string' ? (
            <LegendMarkdown>{children}</LegendMarkdown>
          ) : (
            <Typography variant="h5" sx={legendBodyTextSx}>
              {children}
            </Typography>
          )}
        </Grid>
      );
    }, [children]);

    const coverageText = useMemo(
      () =>
        formatCoverageRange(
          dateCoverage?.startDate,
          dateCoverage?.endDate,
          // Same numeric format as the export title/footer coverage text.
          DateFormat.DayFirstHyphenMonthName,
          dateLocale,
        ),
      [dateCoverage, dateLocale],
    );

    const legendCard = (
      <Paper
        className="legend-card"
        sx={legendItemPaperSx}
        elevation={forPrinting ? 0 : undefined}
        style={
          forPrinting
            ? {
                border: `1px solid ${lightGrey}`,
              }
            : undefined
        }
      >
        <Grid style={{ display: 'flex' }}>
          <Typography style={{ flexGrow: 1 }} variant="h4">
            {title}
          </Typography>
          {!forPrinting && <LayerContentPreview layerId={id} />}
        </Grid>
        <Divider />
        {renderedLegend}
        {showDescription && (
          <>
            {!forPrinting && <LoadingBar layerId={id} />}
            {renderedChildren}
            {coverageText && (
              <Typography variant="h5" sx={legendCoverageTextSx}>
                {t('Coverage')}: {coverageText}
              </Typography>
            )}
          </>
        )}
        {!forPrinting && (
          <>
            <Divider style={{ margin: '8px 0px' }} />
            <Box sx={legendItemActionsSx}>
              <Tooltip title={t('Opacity') as string}>
                <IconButton size="small" onClick={openOpacity}>
                  <Opacity fontSize="small" />
                </IconButton>
              </Tooltip>
              {isAnalysis && (
                <Tooltip title={t('Reverse colors') as string}>
                  <IconButton
                    size="small"
                    onClick={() => dispatch(analysisLayerInvertColors())}
                  >
                    <SwapVert fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
              <>
                <Popover
                  id={opacityId}
                  open={open}
                  anchorEl={opacityEl}
                  onClose={closeOpacity}
                  anchorOrigin={{
                    vertical: 'bottom',
                    horizontal: 'left',
                  }}
                >
                  {renderedOpacitySlider}
                </Popover>
                {isAnalysis ? <AnalysisDownloadButton /> : layerDownloadOptions}
                {canShowRemoveButton && (
                  <Tooltip title={t('Remove layer') as string}>
                    <IconButton size="small" onClick={remove}>
                      <Close fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </>
            </Box>
          </>
        )}
      </Paper>
    );

    if (forPrinting) {
      return <div>{legendCard}</div>;
    }

    return (
      <ListItem disableGutters dense>
        {legendCard}
      </ListItem>
    );
  },
);

export interface DateCoverage {
  startDate?: number;
  endDate?: number;
}

interface LegendItemProps extends PropsWithChildren<{}> {
  id: LayerType['id'];
  title: LayerType['title'];
  legend: LayerType['legend'];
  legendUrl?: string;
  type: LayerType['type'] | 'analysis';
  opacity: LayerType['opacity'];
  fillPattern?: 'left' | 'right';
  extent?: Extent;
  forPrinting?: boolean;
  showDescription?: boolean;
  dateCoverage?: DateCoverage;
  /** Continuous color ramp (end labels + gradient bar) instead of discrete swatches. */
  interpolate?: boolean;
}

export default LegendItem;
