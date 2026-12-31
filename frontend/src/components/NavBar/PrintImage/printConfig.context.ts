import {
  AspectRatio,
  AspectRatioOption,
} from 'components/MapExport/aspectRatioConstants';
import { AdminCodeString, LayerKey } from 'config/types';
import type { LngLatBounds } from 'maplibre-gl';
import React, { createContext } from 'react';
import type { AdminAreaClipPolygon } from 'utils/adminAreaClipPolygon';
import { BatchCadence } from 'utils/batchCadenceUtils';
import { DateCompatibleLayer } from 'utils/server-utils';

// Re-export for backwards compatibility
export type { AspectRatioOption };

export type Toggles = {
  fullLayerDescription: boolean;
  countryMask: boolean;
  mapLabelsVisibility: boolean;
  logoVisibility: boolean;
  legendVisibility: boolean;
  footerVisibility: boolean;
  batchMapsVisibility: boolean;
  bottomLogoVisibility: boolean;
};

export type MapDimensions = {
  aspectRatio: AspectRatio;
};

export type PrintConfigContextType = {
  printConfig?: {
    handleClose: () => void;
    setTitleText: React.Dispatch<React.SetStateAction<string>>;
    debounceCallback: (
      setState: React.Dispatch<React.SetStateAction<string>>,
      value: string,
    ) => void;
    country: string;
    mapDimensions: MapDimensions;
    setMapDimensions: React.Dispatch<React.SetStateAction<MapDimensions>>;
    logo: string;
    logoPosition: number;
    setLogoPosition: React.Dispatch<React.SetStateAction<number>>;
    logoScale: number;
    setLogoScale: React.Dispatch<React.SetStateAction<number>>;
    bottomLogo: string | undefined;
    bottomLogoScale: number;
    setBottomLogoScale: React.Dispatch<React.SetStateAction<number>>;
    toggles: Toggles;
    setToggles: React.Dispatch<React.SetStateAction<Toggles>>;
    legendPosition: number;
    setLegendPosition: React.Dispatch<React.SetStateAction<number>>;
    setFooterText: React.Dispatch<React.SetStateAction<string>>;
    footerTextSize: number;
    setFooterTextSize: React.Dispatch<React.SetStateAction<number>>;
    downloadMenuAnchorEl: HTMLElement | null;
    handleDownloadMenuOpen: (
      event: React.MouseEvent<HTMLButtonElement>,
    ) => void;
    handleDownloadMenuClose: () => void;
    download: (format: 'pdf' | 'jpeg' | 'png') => void;
    downloadBatch: (format: 'pdf' | 'png') => Promise<void>;
    copyBatchMapUrls: () => Promise<void>;
    isDownloading: boolean;
    defaultFooterText: string;
    selectedBoundaries: AdminCodeString[];
    setSelectedBoundaries: React.Dispatch<
      React.SetStateAction<AdminCodeString[]>
    >;
    legendScale: number;
    setLegendScale: React.Dispatch<React.SetStateAction<number>>;
    open: boolean;
    footerHeight: number;
    setDownloadMenuAnchorEl: (anchorEl: HTMLElement | null) => void;
    titleText: string;
    titleRef: React.RefObject<HTMLDivElement | null>;
    footerText: string;
    footerRef: React.RefObject<HTMLDivElement | null>;
    titleHeight: number;
    adminAreaClipPolygon: AdminAreaClipPolygon | null;
    printRef: React.RefObject<HTMLDivElement | null>;
    dateRange: {
      startDate: number | null;
      endDate: number | null;
    };
    setDateRange: React.Dispatch<
      React.SetStateAction<{
        startDate: number | null;
        endDate: number | null;
      }>
    >;
    mapCount: number;
    cadence: BatchCadence;
    setCadence: React.Dispatch<React.SetStateAction<BatchCadence>>;
    dekadInterval: number;
    setDekadInterval: React.Dispatch<React.SetStateAction<number>>;
    filteredBatchDates: number[];
    availableCadences: BatchCadence[];
    disabledCadences: Set<BatchCadence>;
    shouldEnableBatchMaps: boolean;
    shouldShowMultiLayerWarning: boolean;
    aspectRatioOptions: AspectRatioOption[];
    previewBounds: LngLatBounds | null;
    setPreviewBounds: React.Dispatch<React.SetStateAction<LngLatBounds | null>>;
    previewZoom: number | null;
    setPreviewZoom: React.Dispatch<React.SetStateAction<number | null>>;
    previewMapWidth: number | null;
    setPreviewMapWidth: React.Dispatch<React.SetStateAction<number | null>>;
    previewMapHeight: number | null;
    setPreviewMapHeight: React.Dispatch<React.SetStateAction<number | null>>;
    /** True while the preview map or its COG layers are still loading. */
    isPreviewLoading: boolean;
    setIsPreviewLoading: React.Dispatch<React.SetStateAction<boolean>>;
    selectableLayers: DateCompatibleLayer[];
    selectedLayerId: LayerKey | null;
    setSelectedLayerId: React.Dispatch<React.SetStateAction<LayerKey | null>>;
    createScheduledMaps: boolean;
    setCreateScheduledMaps: React.Dispatch<React.SetStateAction<boolean>>;
    createSchedule: (format: 'pdf' | 'png') => Promise<void>;
  };
};

const PrintConfigContext = createContext<PrintConfigContextType>({});

export default PrintConfigContext;
