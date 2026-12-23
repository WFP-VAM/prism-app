import { AdminCodeString, LayerType } from 'config/types';
import type {
  LngLatBounds,
  LngLatBoundsLike,
  Map as MaplibreMap,
  StyleSpecification,
} from 'maplibre-gl';
import React from 'react';
import { LayerDateCoverage } from 'utils/server-utils';

// Re-export aspect ratio types and utilities from the single source of truth
// Types must use `export type` for isolatedModules compatibility
export type {
  AspectRatio,
  AspectRatioOption,
  CustomAspectRatio,
  PresetAspectRatio,
} from './aspectRatioConstants';
// Re-export type guard functions (values, not types)
export {
  isAutoRatio,
  isCustomRatio,
  isPresetRatio,
} from './aspectRatioConstants';

// Import AspectRatio for local use in this file's interfaces
import type { AspectRatio } from './aspectRatioConstants';

export interface MapExportToggles {
  fullLayerDescription: boolean;
  countryMask: boolean;
  mapLabelsVisibility: boolean;
  logoVisibility: boolean;
  legendVisibility: boolean;
  footerVisibility: boolean;
  bottomLogoVisibility?: boolean;
}

export interface ExportMapBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface ExportParams {
  // Layer state (existing pattern)
  hazardLayerIds: string[];
  baselineLayerIds: string[];
  date: string | null;

  // Map bounds (new)
  bounds: ExportMapBounds | null;

  // Print config options
  mapWidth: number; // 50-100
  mapHeight: number; // percentage (defaults to 100)
  aspectRatio: AspectRatio;
  titleText: string;
  footerText: string;
  footerTextSize: number; // 8, 10, 12, 16, 20

  // Position/scale options
  logoPosition: number; // 0 = left, 1 = right
  logoScale: number; // 0.5, 1, 1.5
  legendPosition: number; // 0 = left, 1 = right
  legendScale: number; // 0.5 to 1 (50% to 100%)
  bottomLogoScale: number; // 0.5, 1, 1.5

  // Toggles
  toggles: MapExportToggles;

  // Admin boundary selection for regional clip
  selectedBoundaries: AdminCodeString[];

  // Requester's IANA time zone for the publication date
  publicationTimeZone: string | null;
}

export interface MapExportLayoutProps {
  // Display toggles
  toggles: MapExportToggles;

  // Aspect ratio - map always maintains this ratio
  aspectRatio: AspectRatio;

  // Title/Footer
  titleText: string;
  footerText: string;
  footerTextSize: number;
  layerDate?: number | string | null; // Date for {date} placeholder substitution in title and footer
  // IANA time zone for the footer's publication date. Defaults to the local
  // time zone; batch and scheduled exports pass the requester's.
  publicationTimeZone?: string | null;

  // Logo
  logo?: string;
  logoPosition: number;
  logoScale: number;
  titleHeight?: number; // Height of title bar (for logo positioning when no title)

  // Bottom Logo (e.g., for Somalia country-specific branding)
  bottomLogo?: string;
  bottomLogoScale?: number;

  // Legend
  legendPosition: number;
  legendScale: number;

  // Bounds to fit map to
  bounds?: ExportMapBounds;

  // Map style (from existing map or base style)
  mapStyle: StyleSpecification | string;

  // Optional bounds constraint
  maxBounds?: LngLatBoundsLike;

  // Admin area clip polygon (computed from selected boundaries)
  adminAreaClipPolygon?: GeoJSON.Feature<
    GeoJSON.Polygon | GeoJSON.MultiPolygon
  > | null;

  /** Admin codes selected for regional mask; empty = full-country mask. */
  selectedBoundaries?: AdminCodeString[];

  // For capturing the rendered output
  printRef?: React.RefObject<HTMLDivElement | null>;
  titleRef?: React.RefObject<HTMLDivElement | null>;
  footerRef?: React.RefObject<HTMLDivElement | null>;

  // Footer height for positioning scale bar and north arrow
  footerHeight?: number;

  // AA markers (for anticipatory action layers)
  aaMarkers?: Array<{
    district: string;
    longitude: number;
    latitude: number;
    icon: React.ReactNode;
  }>;
  floodStations?: Array<any>;
  activePanel?: string; // Panel.AnticipatoryActionDrought | Panel.AnticipatoryActionFlood

  // Layers with fill patterns (for loading images)
  adminLevelLayersWithFillPattern?: Array<any>;

  // Selected layers to render on the map
  // NOTE: Layer rendering logic must be kept in sync with MapView/Map/index.tsx
  selectedLayers?: LayerType[];

  // Callback when the export map instance is ready (for PMTiles boundary queries)
  onBaseMapReady?: (map: MaplibreMap) => void;

  // Callback for map load (called after all sources are loaded)
  onMapLoad?: (e: any) => void;

  // Callback when map bounds/zoom change (for capturing preview state)
  onBoundsChange?: (bounds: LngLatBounds, zoom: number) => void;

  // Callback when map dimensions change (for capturing dimensions when aspectRatio is 'Auto')
  onMapDimensionsChange?: (width: number, height: number) => void;

  // When true, sets window.PRISM_READY = true after all sources load.
  // Used by ExportView for server-side rendering with Playwright.
  signalExportReady?: boolean;

  // Layer coverage information for displaying in the footer
  layersCoverage?: LayerDateCoverage[];
}
