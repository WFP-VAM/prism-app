import type { Layer } from '@deck.gl/core';
import { MaskExtension } from '@deck.gl/extensions';
import { GeoJsonLayer } from '@deck.gl/layers';
import type { GetTileDataOptions } from '@developmentseed/deck.gl-geotiff';
import {
  COGLayer as DeckCOGLayer,
  type COGLayerProps as DeckCOGLayerProps,
} from '@developmentseed/deck.gl-geotiff';
import type {
  MinimalTileData,
  RasterModule,
  RenderTileResult,
} from '@developmentseed/deck.gl-raster';
import {
  Colormap,
  createColormapTexture,
  CreateTexture,
  FilterNoDataVal,
  LinearRescale,
} from '@developmentseed/deck.gl-raster/gpu-modules';
import { GeoTIFF, type Overview } from '@developmentseed/geotiff';
import type { Texture } from '@luma.gl/core';
import { useClip } from 'components/MapExport/clipContext';
import {
  cogLoadingKey,
  CogLoadingScopeContext,
} from 'components/MapExport/cogLoadingScopeContext';
import { useDeckGLLayers } from 'components/MapView/DeckGLLayersContext';
import {
  applyConfidenceMask,
  ftwConfidenceMaskMin,
  resolveMaskImage,
} from 'components/MapView/Layers/COGLayer/confidenceMask';
import {
  applyDeploymentClip,
  type DeploymentClipFeature,
  geotiffTileBbox3857,
} from 'components/MapView/Layers/COGLayer/deploymentClip';
import type {
  AffineTransform,
  PresignedCogUrl,
} from 'components/MapView/Layers/raster-utils';
import {
  getPresignedCogUrls,
  getPublicCogUrls,
  getStacTransformOverride,
  overviewsFollowTransform,
} from 'components/MapView/Layers/raster-utils';
import { appConfig } from 'config';
import type { CogLayerProps, LegendDefinition } from 'config/types';
import {
  finishLayerLoading,
  resetLayerLoading,
  startLayerLoading,
} from 'context/cogLayerLoadingStateSlice';
import { addNotification } from 'context/notificationStateSlice';
import { opacitySelector } from 'context/opacityStateSlice';
import { availableDatesSelector } from 'context/serverStateSlice';
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useDispatch } from 'react-redux';
import { COG_PROXY_API } from 'utils/constants';
import { getRequestDate } from 'utils/server-utils';
import { useDefaultDate } from 'utils/useDefaultDate';
import { useDeploymentClipPolygon } from 'utils/useDeploymentClipPolygon';

// A COG URL, plus the opened GeoTIFF when its STAC transform was applied.
type CogSource = PresignedCogUrl & { geotiff?: GeoTIFF };

/**
 * Open a COG and render it with its STAC item's geotransform when that only
 * corrects float32 rounding in the header (see getStacTransformOverride).
 * Overviews derive their transforms from the full-resolution one, so the
 * override covers every zoom level.
 */
async function openCogWithStacTransform(
  url: string,
  stacTransform: AffineTransform,
): Promise<GeoTIFF> {
  const geotiff = await GeoTIFF.fromUrl(url);
  const override = getStacTransformOverride(
    geotiff.transform,
    stacTransform,
    geotiff.width,
    geotiff.height,
  );
  if (override) {
    Object.defineProperty(geotiff, 'transform', { value: override });
    if (!overviewsFollowTransform(geotiff, override)) {
      console.warn(
        `COGLayer: overviews of ${url} ignored the STAC transform override; zoomed-out tiles may be misplaced`,
      );
    }
  }
  return geotiff;
}

export interface COGLayerComponentProps {
  layer: CogLayerProps;
  before?: string;
}

type PrismCOGLayerExtraProps = {
  onViewportTilesLoaded?: () => void;
  onTileLoadFailed?: () => void;
  /** Hide when viewport zoom is above this (hand off to PMTiles vectors). */
  visibleMaxZoom?: number | null;
  visibleMinZoom?: number | null;
};

/**
 * RasterTileLayer does not forward TileLayer load callbacks or
 * visibleMin/MaxZoom to its inner TileLayer. Re-inject them via `clone()` so
 * the legend loading bar tracks tile fetch and the COG hides at the PMTiles
 * zoom threshold.
 */
class PrismCOGLayer<
  DataT extends MinimalTileData = MinimalTileData,
> extends DeckCOGLayer<DataT> {
  static layerName = 'PrismCOGLayer';

  renderLayers(): Layer | null {
    const inner = super.renderLayers();
    if (!inner) {
      return inner;
    }
    const {
      onViewportTilesLoaded,
      onTileLoadFailed,
      visibleMaxZoom,
      visibleMinZoom,
    } = this.props as DeckCOGLayerProps<DataT> & PrismCOGLayerExtraProps;
    return inner.clone({
      onViewportLoad: onViewportTilesLoaded,
      onTileError: () => {
        onTileLoadFailed?.();
      },
      // RasterTileLayer only forwards minZoom/maxZoom (overview caps) — not
      // deck.gl's visible*Zoom viewport gates. Pass them onto the TileLayer.
      ...(visibleMaxZoom != null ? { visibleMaxZoom } : {}),
      ...(visibleMinZoom != null ? { visibleMinZoom } : {}),
    } as Parameters<Layer['clone']>[0]);
  }
}

// --- Colormap helpers ---

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/**
 * Build a 256×1 RGBA ImageData from legend breakpoints.
 * Texel i maps to value = minValue + (i/255)*(maxValue-minValue).
 *
 * Default is discrete bins (last legend threshold ≤ value wins) — same as WMS
 * hazard classes. With `interpolate`, colors blend linearly between adjacent
 * stops (FTW density ramp).
 *
 * Values listed in `transparentValues` (e.g. 0 = no prediction) get alpha 0 so
 * empty cells stay clear even if GPU nodata discard misses them.
 */
function buildColormapImageData(
  legend: LegendDefinition,
  minValue: number,
  maxValue: number,
  transparentValues: number[] = [],
  interpolate = false,
): ImageData {
  const data = new Uint8ClampedArray(256 * 4);
  const range = maxValue - minValue;
  const transparentZero = transparentValues.includes(0);
  const stops = legend
    .map(item => ({
      value: Number(item.value),
      rgb: hexToRgb(item.color),
    }))
    .filter(s => !Number.isNaN(s.value))
    .sort((a, b) => a.value - b.value);

  for (let i = 0; i < 256; i++) {
    const value = minValue + (i / 255) * range;
    let r = 0;
    let g = 0;
    let b = 0;

    if (stops.length === 0) {
      // keep black
    } else if (!interpolate || stops.length === 1) {
      let color = stops[0]!.rgb;
      for (let j = stops.length - 1; j >= 0; j--) {
        if (value >= stops[j]!.value) {
          color = stops[j]!.rgb;
          break;
        }
      }
      [r, g, b] = color;
    } else if (value <= stops[0]!.value) {
      [r, g, b] = stops[0]!.rgb;
    } else if (value >= stops[stops.length - 1]!.value) {
      [r, g, b] = stops[stops.length - 1]!.rgb;
    } else {
      let hi = 1;
      while (hi < stops.length && value > stops[hi]!.value) {
        hi += 1;
      }
      const lo = hi - 1;
      const loStop = stops[lo]!;
      const hiStop = stops[hi]!;
      const t =
        (value - loStop.value) / Math.max(hiStop.value - loStop.value, 1e-6);
      r = Math.round(loStop.rgb[0] + t * (hiStop.rgb[0] - loStop.rgb[0]));
      g = Math.round(loStop.rgb[1] + t * (hiStop.rgb[1] - loStop.rgb[1]));
      b = Math.round(loStop.rgb[2] + t * (hiStop.rgb[2] - loStop.rgb[2]));
    }

    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    // Match FTW: band <= 0 is transparent when 0 is configured as nodata.
    data[i * 4 + 3] = transparentZero && value <= 0 ? 0 : 255;
  }

  return new ImageData(data, 256, 1);
}

// --- Tile data types ---

type TileData = {
  height: number;
  width: number;
  texture: Texture;
  byteLength: number;
};

// --- Factory for per-layer getTileData / renderTile closures ---

interface COGRenderConfig {
  legend: LegendDefinition;
  minValue: number;
  maxValue: number;
  scale: number;
  offset: number;
  /** Pixel values to discard (transparent). Matches FTW `band <= 0` + uint8 nodata. */
  nodataRef: { current: number[] };
  /** Linear blend between legend stops (continuous ramps). Default is discrete bins. */
  interpolate: boolean;
  /** Same-grid confidence COG; loaded async before tiles register. */
  maskGeotiffRef: { current: GeoTIFF | null };
  /** Keep density pixels with mask >= maskMin. */
  maskMin?: number;
  /** Deployment country outline; pixels outside are set to nodata. */
  clipFeatureRef: { current: DeploymentClipFeature | null };
}

function createTileHandlers(config: COGRenderConfig) {
  let colormapTex: Texture | null = null;

  const getTileData = async (
    image: GeoTIFF | Overview,
    options: GetTileDataOptions,
  ): Promise<TileData> => {
    const { device, x, y, signal, pool } = options;
    const maskGeotiff = config.maskGeotiffRef.current;
    const maskMin = config.maskMin;
    const maskImage =
      maskGeotiff != null && maskMin != null
        ? resolveMaskImage(maskGeotiff, image)
        : null;

    const [tile, maskTile] = await Promise.all([
      image.fetchTile(x, y, {
        signal,
        pool,
        boundless: false,
      }),
      maskImage
        ? maskImage.fetchTile(x, y, {
            signal,
            pool,
            boundless: false,
          })
        : Promise.resolve(null),
    ]);
    const { array } = tile;

    if (array.layout === 'band-separate') {
      throw new Error('Expected pixel-interleaved layout');
    }

    const { width, height, data } = array;

    // Convert Int16 (or any integer type) to Float32 for GPU compatibility,
    // applying the wcsConfig affine transform (value * scale + offset) so
    // rendered values match the rest of the app (e.g. NDVI uses scale 0.0001,
    // temperature layers use offset -273 for Kelvin -> Celsius).
    //
    // FilterNoDataVal uses a fixed shader module name ("nodata"), so only ONE
    // instance can be in the pipeline. Collapse every configured nodata
    // sentinel onto the primary value before upload.
    const floatData = new Float32Array(data.length);
    const { scale, offset } = config;
    const nodataValues = config.nodataRef.current;
    const nodataSet = new Set(nodataValues);
    const primaryNodata = nodataValues[0] ?? 0;

    // FTW overview: hide density where confidence uint8 is below threshold.
    if (maskTile && maskMin != null) {
      const maskArray = maskTile.array;
      if (maskArray.layout === 'band-separate') {
        throw new Error('Expected pixel-interleaved mask layout');
      }
      applyConfidenceMask(data, maskArray.data, maskMin, primaryNodata);
    }

    const clipFeature = config.clipFeatureRef.current;
    if (clipFeature) {
      applyDeploymentClip(
        data,
        width,
        height,
        geotiffTileBbox3857(image, x, y, width, height),
        clipFeature,
        primaryNodata,
      );
    }

    for (let i = 0; i < data.length; i++) {
      const raw = data[i]!;
      const v = nodataSet.has(raw) ? primaryNodata : raw;
      floatData[i] = v * scale + offset;
    }

    const texture = device.createTexture({
      data: floatData,
      format: 'r32float',
      width,
      height,
      sampler: { minFilter: 'nearest', magFilter: 'nearest' },
    });

    // Lazily create the colormap texture on first tile load
    if (!colormapTex) {
      colormapTex = createColormapTexture(
        device,
        buildColormapImageData(
          config.legend,
          config.minValue,
          config.maxValue,
          config.nodataRef.current,
          config.interpolate,
        ),
      );
    }

    return { texture, width, height, byteLength: floatData.byteLength };
  };

  const renderTile = (tileData: TileData): RenderTileResult => {
    // FilterNoDataVal's module name is always "nodata" — duplicate instances
    // overwrite each other's uniforms. Use a single filter on the primary
    // sentinel (extras already collapsed in getTileData).
    const primaryNodata = config.nodataRef.current[0];
    const nodataFilters =
      primaryNodata !== undefined
        ? [
            {
              module: FilterNoDataVal,
              props: {
                value: primaryNodata * config.scale + config.offset,
              },
            },
          ]
        : [];
    const pipeline: RasterModule[] = [
      { module: CreateTexture, props: { textureName: tileData.texture } },
      ...nodataFilters,
      {
        module: LinearRescale,
        props: { rescaleMin: config.minValue, rescaleMax: config.maxValue },
      },
      ...(colormapTex
        ? [
            {
              module: Colormap,
              props: { colormapTexture: colormapTex, colormapIndex: 0 },
            },
          ]
        : []),
    ];
    return { renderPipeline: pipeline };
  };

  return { getTileData, renderTile };
}

// --- React component ---

const STATIC_PATH_DATE_KEY = 'static';

const COGLayerComponent = memo(({ layer, before }: COGLayerComponentProps) => {
  const {
    id,
    collection,
    band,
    opacity,
    legend,
    wcsConfig,
    publicAssets,
    stacApiUrl,
    path,
    maxZoom,
    minZoom,
    clipToDeployment,
  } = layer;

  const dispatch = useDispatch();
  const loadingKey = cogLoadingKey(useContext(CogLoadingScopeContext), id);
  const selectedDate = useDefaultDate(id);
  const serverAvailableDates = useSelector(availableDatesSelector);
  // activateAll groups: opacity slider targets the main layer id.
  const opacityLayerId = layer.group?.activateAll
    ? (layer.group.layers.find(l => l.main)?.id ?? id)
    : id;
  const opacityState = useSelector(opacitySelector(opacityLayerId));
  const { polygon: deploymentClipPolygon, failed: deploymentClipFailed } =
    useDeploymentClipPolygon(Boolean(clipToDeployment));

  const { registerLayer, unregisterLayer } = useDeckGLLayers();
  const registerRef = useRef(registerLayer);
  const unregisterRef = useRef(unregisterLayer);
  registerRef.current = registerLayer;
  unregisterRef.current = unregisterLayer;

  const effectiveOpacity = opacityState ?? opacity;
  const clipReady = !clipToDeployment || deploymentClipPolygon != null;

  const layerAvailableDates = serverAvailableDates[id];
  const queryDate = getRequestDate(layerAvailableDates, selectedDate);
  const dateString = path
    ? STATIC_PATH_DATE_KEY
    : selectedDate
      ? (queryDate ? new Date(queryDate) : new Date())
          .toISOString()
          .slice(0, 10)
      : undefined;

  const [fetchedData, setFetchedData] = useState<{
    dateString: string;
    urls: CogSource[];
  } | null>(null);
  const registeredIdsRef = useRef<string[]>([]);
  const pendingItemsRef = useRef<Set<string>>(new Set());
  const pendingUrlsKeyRef = useRef<string>('');
  const markItemCompleteRef = useRef<(itemId: string) => void>(() => {});
  markItemCompleteRef.current = (itemId: string) => {
    pendingItemsRef.current.delete(itemId);
    if (pendingItemsRef.current.size === 0) {
      dispatch(finishLayerLoading(loadingKey));
    }
  };
  const presignedUrls = useMemo(
    () =>
      fetchedData !== null && fetchedData.dateString === dateString
        ? fetchedData.urls
        : [],
    [fetchedData, dateString],
  );

  // Value domain from the sorted legend breakpoints; a non-zero min lets
  // negative-valued legends (e.g. SPI) render instead of clamping below 0.
  const rawMax = legend?.length ? Number(legend[legend.length - 1].value) : 300;
  const rawMin = legend?.length ? Number(legend[0].value) : 0;
  // Guard against a degenerate/inverted range (divide-by-zero in rescale).
  const minValue = Math.min(rawMin, rawMax);
  const maxValue = rawMax > rawMin ? rawMax : rawMin + 1;

  const scale = wcsConfig?.scale ?? 1;
  const offset = wcsConfig?.offset ?? 0;
  const interpolate = wcsConfig?.interpolate ?? false;
  const maskPath = wcsConfig?.maskPath;
  const maskMin =
    wcsConfig?.confidenceThreshold != null
      ? ftwConfidenceMaskMin(wcsConfig.confidenceThreshold)
      : undefined;
  const nodataFromConfig =
    wcsConfig?.noData === undefined
      ? []
      : Array.isArray(wcsConfig.noData)
        ? wcsConfig.noData
        : [wcsConfig.noData];
  const nodataRef = useRef<number[]>(nodataFromConfig);
  // Keep in sync if config changes without remounting.
  nodataRef.current =
    nodataFromConfig.length > 0 ? nodataFromConfig : nodataRef.current;
  const maskGeotiffRef = useRef<GeoTIFF | null>(null);
  // Print/export: the selected admin area comes from MapExport's ClipProvider
  // (null in the live map). COG tiles are drawn by deck.gl, so the MapLibre
  // `clip://` raster protocol used for WMS layers can't reach them. Clip with a
  // deck.gl mask layer instead, which is evaluated per screen pixel (masking
  // the 0.05° source pixels would leave blocky edges).
  const exportClip = useClip();
  const exportClipId = exportClip?.clipId ?? '';
  const exportClipPolygon = exportClip?.clipPolygon ?? null;
  const clipMaskId = `cog-clip-mask-${id}`;
  const clipFeatureRef = useRef<DeploymentClipFeature | null>(null);
  clipFeatureRef.current = clipToDeployment ? deploymentClipPolygon : null;
  const [maskReady, setMaskReady] = useState(!maskPath);

  useEffect(() => {
    if (!maskPath) {
      maskGeotiffRef.current = null;
      setMaskReady(true);
      return undefined;
    }
    let cancelled = false;
    setMaskReady(false);
    maskGeotiffRef.current = null;
    GeoTIFF.fromUrl(maskPath)
      .then(geotiff => {
        if (!cancelled) {
          maskGeotiffRef.current = geotiff;
          setMaskReady(true);
        }
      })
      .catch(err => {
        if (!cancelled) {
          console.error(`COGLayer [${id}]: failed to load mask COG`, err);
          dispatch(
            addNotification({
              message: `Failed to load confidence mask for "${layer.title}": ${err.message}`,
              type: 'warning',
            }),
          );
          setMaskReady(false);
          // Effect B never registers tiles without the mask; end the loading bar.
          dispatch(finishLayerLoading(loadingKey));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [maskPath, id, dispatch, layer.title]);

  const renderConfigRef = useRef<COGRenderConfig>({
    legend,
    minValue,
    maxValue,
    scale,
    offset,
    nodataRef,
    interpolate,
    maskGeotiffRef,
    maskMin,
    clipFeatureRef,
  });
  renderConfigRef.current = {
    legend,
    minValue,
    maxValue,
    scale,
    offset,
    nodataRef,
    interpolate,
    maskGeotiffRef,
    maskMin,
    clipFeatureRef,
  };

  const tileHandlersRef = useRef<ReturnType<typeof createTileHandlers> | null>(
    null,
  );
  const legendKeyRef = useRef<string>('');
  const currentLegendKey = `${legend?.map(l => `${l.value}:${l.color}`).join(',') ?? ''}:${scale}:${offset}:${interpolate}:${maskPath ?? ''}:${maskMin ?? ''}`;
  if (currentLegendKey !== legendKeyRef.current) {
    legendKeyRef.current = currentLegendKey;
    tileHandlersRef.current = createTileHandlers(renderConfigRef.current);
  }

  // Effect A: direct public path, or STAC presigned URLs when date/collection changes.
  useEffect(() => {
    if (path) {
      dispatch(startLayerLoading(loadingKey));
      setFetchedData({
        dateString: STATIC_PATH_DATE_KEY,
        urls: [{ item_id: 'direct', url: path }],
      });
      return () => {
        registeredIdsRef.current.forEach(lid => unregisterRef.current(lid));
        registeredIdsRef.current = [];
        pendingItemsRef.current = new Set();
        pendingUrlsKeyRef.current = '';
        dispatch(resetLayerLoading(loadingKey));
        setFetchedData(null);
      };
    }

    if (!dateString || !collection) {
      setFetchedData(null);
      return undefined;
    }

    let cancelled = false;

    dispatch(startLayerLoading(loadingKey));

    const deploymentBbox = appConfig.map.boundingBox as
      | [number, number, number, number]
      | undefined;

    const urlsPromise =
      publicAssets && stacApiUrl
        ? getPublicCogUrls(
            stacApiUrl,
            collection,
            dateString,
            band,
            deploymentBbox,
          )
        : getPresignedCogUrls(collection, dateString, band, deploymentBbox);
    urlsPromise
      // Open COGs with a STAC transform here rather than in Effect B, so the
      // GeoTIFF instance stays stable: DeckCOGLayer re-parses whenever its
      // `geotiff` prop changes identity. Only public STAC lookups carry a
      // transform, so `url` is directly fetchable.
      .then((urls: PresignedCogUrl[]) =>
        Promise.all(
          urls.map(
            async (u): Promise<CogSource> =>
              u.transform
                ? {
                    ...u,
                    geotiff: await openCogWithStacTransform(u.url, u.transform),
                  }
                : u,
          ),
        ),
      )
      .then((urls: CogSource[]) => {
        if (!cancelled) {
          setFetchedData({ dateString, urls });
          if (urls.length === 0) {
            dispatch(finishLayerLoading(loadingKey));
          }
        }
      })
      .catch(err => {
        if (!cancelled) {
          console.error(`COGLayer [${id}]: failed to load presigned URLs`, err);
          setFetchedData(null);
          dispatch(finishLayerLoading(loadingKey));
          dispatch(
            addNotification({
              message: `Failed to load COG layer "${layer.title}": ${err.message}`,
              type: 'warning',
            }),
          );
        }
      });

    return () => {
      cancelled = true;
      registeredIdsRef.current.forEach(lid => unregisterRef.current(lid));
      registeredIdsRef.current = [];
      pendingItemsRef.current = new Set();
      pendingUrlsKeyRef.current = '';
      dispatch(resetLayerLoading(loadingKey));
      setFetchedData(null);
    };
  }, [
    id,
    loadingKey,
    collection,
    band,
    publicAssets,
    stacApiUrl,
    dateString,
    dispatch,
    layer.title,
    path,
  ]);

  // end the loading bar instead of spinning forever
  useEffect(() => {
    if (clipToDeployment && deploymentClipFailed) {
      dispatch(finishLayerLoading(loadingKey));
    }
  }, [clipToDeployment, deploymentClipFailed, dispatch, id]);

  // Mask layer (renders nothing itself) that PrismCOGLayer tiles are clipped to.
  useEffect(() => {
    if (!exportClipPolygon) {
      return undefined;
    }
    registerRef.current(
      clipMaskId,
      new GeoJsonLayer({
        id: clipMaskId,
        data: exportClipPolygon,
        operation: 'mask',
        // In interleaved mode deck.gl only draws layers whose beforeId matches
        // the group being rendered, mask pass included. Without the COG's
        // beforeId the mask is empty and the COG disappears.
        beforeId: before,
        filled: true,
        stroked: false,
        pickable: false,
      } as ConstructorParameters<typeof GeoJsonLayer>[0]),
    );
    return () => unregisterRef.current(clipMaskId);
  }, [clipMaskId, exportClipPolygon, before]);

  // Effect B: register/update deck layers when urls, opacity, or z-order change.
  useEffect(() => {
    // Wait for confidence mask + deployment clip (same gate as PMTiles).
    if (!presignedUrls.length || !maskReady || !clipReady) {
      return undefined;
    }

    const handlers = tileHandlersRef.current;
    if (!handlers) {
      return undefined;
    }

    const deckLayerIds: string[] = [];
    const urlsKey = `${dateString ?? ''}:${presignedUrls
      .map(u => u.item_id)
      .join(',')}`;
    if (pendingUrlsKeyRef.current !== urlsKey) {
      pendingUrlsKeyRef.current = urlsKey;
      pendingItemsRef.current = new Set(presignedUrls.map(u => u.item_id));
    }

    presignedUrls.forEach(
      ({ item_id, url, public: isPublic, geotiff: stacGeotiff }) => {
        const deckLayerId = `cog-${id}-${item_id}`;
        deckLayerIds.push(deckLayerId);
        // Direct `path` COGs and public STAC assets (e.g. Source Cooperative)
        // already send CORS; HDC STAC assets still need the API proxy until
        // bucket CORS is fixed.
        const geotiff =
          stacGeotiff ??
          (path || isPublic
            ? url
            : `${COG_PROXY_API}?url=${encodeURIComponent(url)}`);

        registerRef.current(
          deckLayerId,
          new PrismCOGLayer<TileData>({
            id: deckLayerId,
            geotiff,
            getTileData: handlers.getTileData,
            renderTile: handlers.renderTile,
            opacity: effectiveOpacity,
            ...(maxZoom != null ? { visibleMaxZoom: maxZoom } : {}),
            ...(minZoom != null ? { visibleMinZoom: minZoom } : {}),
            onGeoTIFFLoad: (geotiffMeta: GeoTIFF) => {
              // Config wins (set above). Else fall back to GeoTIFF metadata.
              if (nodataFromConfig.length > 0) {
                return;
              }
              if (geotiffMeta.nodata != null) {
                nodataRef.current = [geotiffMeta.nodata];
              }
            },
            onViewportTilesLoaded: () => markItemCompleteRef.current(item_id),
            onTileLoadFailed: () => markItemCompleteRef.current(item_id),
            beforeId: before,
            ...(exportClipId
              ? {
                  extensions: [new MaskExtension()],
                  maskId: clipMaskId,
                  // Single non-instanced mesh per tile.
                  maskByInstance: false,
                }
              : {}),
          } as DeckCOGLayerProps<TileData> & PrismCOGLayerExtraProps),
        );
      },
    );

    registeredIdsRef.current = deckLayerIds;

    return undefined;
  }, [
    id,
    path,
    maxZoom,
    minZoom,
    presignedUrls,
    dateString,
    effectiveOpacity,
    before,
    currentLegendKey,
    maskReady,
    clipReady,
    exportClipId,
    clipMaskId,
    dispatch,
  ]);

  return null;
});

export default COGLayerComponent;
