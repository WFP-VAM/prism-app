import 'chartjs-plugin-annotation';

import { Close, GetApp, TableChart } from '@mui/icons-material';
import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import Chart from 'chart.js';
import {
  AAFloodDataSelector,
  setAAFloodStationDetailActiveTab,
  setAAFloodStationDetailViewMode,
} from 'context/anticipatoryAction/AAFloodStateSlice';
import {
  combinationRank,
  defaultChartPhase,
  defaultSeverity,
  phaseStatusLevel,
} from 'context/anticipatoryAction/AAFloodStateSlice/floodStatus';
import {
  AAFloodPhase,
  AAFloodRiskLevelType,
  AAFloodSeverityKey,
  FloodStation,
  FloodTriggerCombination,
} from 'context/anticipatoryAction/AAFloodStateSlice/types';
import {
  floodStationKey,
  forecastLeadDay,
  getFloodRiskColor,
  isForecastDateInWindow,
  parseFloodStatus,
} from 'context/anticipatoryAction/AAFloodStateSlice/utils';
import { useSafeTranslation } from 'i18n';
import sortBy from 'lodash/sortBy';
import { cyanBlue } from 'muiTheme';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { useMemo, useRef, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import { getFormattedDate } from 'utils/date-utils';

import {
  AAFloodColors,
  CHART_WIDTH,
  ForecastWindowPerCountry,
  TABLE_WIDTH,
} from '../constants';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function dayMon(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) {
    return iso;
  }
  return `${Number(match[3])}-${MONTHS[Number(match[2]) - 1]}`;
}

// ColorBrewer Reds, 5 classes. Equal 20-point bins of the daily exceedance.
const PROBABILITY_QUINTILES = [
  '#fee5d9',
  '#fcae91',
  '#fb6a4a',
  '#de2d26',
  '#a50f15',
] as const;

function probabilityQuintile(value: number): { fill: string; text: string } {
  const bin = Math.min(4, Math.max(0, Math.floor(value / 20)));
  return {
    fill: PROBABILITY_QUINTILES[bin],
    text: bin >= 3 ? '#fff' : '#1a1a1a',
  };
}

type DailyExceedance = {
  values: (number | null)[];
  dates: string[];
  beginIdx: number;
  endIdx: number;
  met: boolean;
  status: string;
  avg: string;
  trigger: string;
  chipFill?: string;
  chipInk?: string;
};

function daySlots(
  xs: number[],
  leftLimit: number,
  rightLimit: number,
): { left: number; right: number; cx: number }[] {
  return xs.map((x, i) => {
    const prev = i > 0 ? xs[i - 1] : x - (xs[1] - xs[0] || 36);
    const next = i < xs.length - 1 ? xs[i + 1] : x + (x - xs[i - 1] || 36);
    const left = Math.max((prev + x) / 2 + 1.5, leftLimit);
    const right = Math.min((x + next) / 2 - 1.5, rightLimit);
    return { left, right: Math.max(right, left + 8), cx: x };
  });
}

const dailyExceedancePlugin = {
  beforeDatasetsDraw(chart: any) {
    const spec = chart.options?.dailyExceedance as DailyExceedance | undefined;
    if (!spec || spec.beginIdx < 0 || spec.endIdx < spec.beginIdx) {
      return;
    }
    const xScale = chart.scales?.['x-axis-0'];
    const area = chart.chartArea;
    if (!xScale || !area) {
      return;
    }
    const n = spec.values.length;
    const xs = Array.from({ length: n }, (_v, i) => xScale.getPixelForTick(i));
    const slots = daySlots(xs, area.left, area.right);
    const start = slots[spec.beginIdx];
    const end = slots[spec.endIdx];
    if (!start || !end) {
      return;
    }
    const { ctx } = chart;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(
      start.left,
      area.top,
      end.right - start.left,
      area.bottom - area.top,
    );
    ctx.restore();
  },
  afterDraw(chart: any) {
    drawThresholdCallout(chart);
    const spec = chart.options?.dailyExceedance as DailyExceedance | undefined;
    if (!spec?.values.length) {
      return;
    }
    const xScale = chart.scales?.['x-axis-0'];
    const area = chart.chartArea;
    if (!xScale || !area) {
      return;
    }
    const { ctx } = chart;
    const n = spec.values.length;
    const xs = Array.from({ length: n }, (_v, i) => xScale.getPixelForTick(i));
    const rightLimit = Math.min(area.right, chart.width - 2);
    const slots = daySlots(xs, area.left, rightLimit);
    const boxH = 20;
    const boxTop = area.bottom + 8;
    ctx.save();
    spec.values.forEach((value, i) => {
      const slot = slots[i];
      const shade = value == null ? null : probabilityQuintile(value);
      ctx.fillStyle = shade?.fill ?? '#f3f3f3';
      ctx.fillRect(slot.left, boxTop, slot.right - slot.left, boxH);
      ctx.fillStyle = shade?.text ?? '#1a1a1a';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = (slot.left + slot.right) / 2;
      if (value != null) {
        ctx.fillText(`${Math.round(value)}%`, cx, boxTop + boxH / 2);
      }
      ctx.fillStyle = '#333';
      ctx.font = '9px sans-serif';
      ctx.textBaseline = 'top';
      const date = spec.dates[i] ?? '';
      const dateW = ctx.measureText(date).width;
      const dateX = Math.min(
        Math.max(cx, area.left + dateW / 2),
        rightLimit - dateW / 2,
      );
      ctx.fillText(date, dateX, boxTop + boxH + 3);
    });
    if (spec.beginIdx >= 0 && spec.endIdx >= spec.beginIdx) {
      const start = slots[spec.beginIdx];
      const end = slots[spec.endIdx];
      const x0 = start.left - 1;
      const x1 = end.right + 1;
      const frameBottom = boxTop + boxH + 16;
      ctx.strokeStyle = '#8A8A8A';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
      ctx.strokeRect(x0, boxTop - 2, x1 - x0, frameBottom - (boxTop - 2));

      ctx.font = '10px sans-serif';
      const checkW = spec.met ? 11 : 0;
      const statusW = ctx.measureText(spec.status).width + 14 + checkW;
      ctx.font = 'bold 10px sans-serif';
      const avgW = spec.avg ? ctx.measureText(spec.avg).width : 0;
      ctx.font = '10px sans-serif';
      const triggerW = spec.trigger ? ctx.measureText(spec.trigger).width : 0;
      const partGap = 8;
      const total =
        statusW +
        (spec.avg ? partGap + avgW : 0) +
        (spec.trigger ? partGap + triggerW : 0);
      let x = Math.min(
        Math.max((x0 + x1) / 2 - total / 2, 4),
        chart.width - total - 4,
      );
      const y = frameBottom + 6;
      const chipH = 16;
      const radius = 8;
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + statusW, y, x + statusW, y + chipH, radius);
      ctx.arcTo(x + statusW, y + chipH, x, y + chipH, radius);
      ctx.arcTo(x, y + chipH, x, y, radius);
      ctx.arcTo(x, y, x + statusW, y, radius);
      ctx.closePath();
      const chipFill = spec.met ? (spec.chipFill ?? '#6E6E6E') : '#fff';
      const chipInk = spec.met ? (spec.chipInk ?? '#fff') : '#1a1a1a';
      ctx.fillStyle = chipFill;
      ctx.fill();
      ctx.strokeStyle = spec.met
        ? chipInk === '#1a1a1a'
          ? '#6F5600'
          : chipFill
        : '#8A8A8A';
      ctx.stroke();
      ctx.textBaseline = 'middle';
      if (spec.met) {
        ctx.strokeStyle = chipInk;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + 6, y + 8);
        ctx.lineTo(x + 9, y + 11);
        ctx.lineTo(x + 14, y + 5);
        ctx.stroke();
        ctx.fillStyle = chipInk;
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(spec.status, x + 6 + checkW, y + chipH / 2);
      } else {
        ctx.fillStyle = '#1a1a1a';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(spec.status, x + statusW / 2, y + chipH / 2);
      }
      x += statusW + partGap;
      if (spec.avg) {
        ctx.font = 'bold 10px sans-serif';
        ctx.fillStyle = '#1a1a1a';
        ctx.textAlign = 'left';
        ctx.fillText(spec.avg, x, y + chipH / 2);
        x += avgW + partGap;
      }
      if (spec.trigger) {
        ctx.font = '10px sans-serif';
        ctx.fillStyle = '#333';
        ctx.textAlign = 'left';
        ctx.fillText(spec.trigger, x, y + chipH / 2);
      }
    }
    ctx.restore();
  },
};

const CHART_FONT = 'Roboto, Helvetica, Arial, sans-serif';

function drawThresholdCallout(chart: any) {
  const callout = chart.options?.thresholdCallout as
    | { value: number; color: string; text: string }
    | undefined;
  const yScale = chart.scales?.['y-axis-0'];
  const area = chart.chartArea;
  if (!callout || !yScale || !area) {
    return;
  }
  const y = yScale.getPixelForValue(callout.value);
  if (y < area.top - 2 || y > area.bottom - 2) {
    return;
  }
  const { ctx } = chart;
  ctx.save();
  ctx.font = `11px ${CHART_FONT}`;
  const textW = ctx.measureText(callout.text).width;
  const padX = 4;
  const boxW = textW + padX * 2;
  const boxH = 16;
  if (boxW > area.right - area.left - 36) {
    ctx.restore();
    return;
  }
  const x = area.right - boxW - 4;
  // Above the line when it fits, otherwise below it (threshold near the top).
  const above = y - boxH - 3;
  const top =
    above >= area.top + 2 ? above : Math.min(y + 3, area.bottom - boxH - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillRect(x, top, boxW, boxH);
  ctx.fillStyle = callout.color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(callout.text, x + padX, top + boxH / 2);
  ctx.restore();
}

if (!(Chart as any).__prismDailyExceedance) {
  Chart.plugins.register(dailyExceedancePlugin);
  (Chart as any).__prismDailyExceedance = true;
}

// A near-black series line disappears on the dark tooltip. Use white then.
function tooltipLineColor(color: string): string {
  const channels = color.match(/\d+/g);
  if (!channels || channels.length < 3) {
    return color;
  }
  const [red, green, blue] = channels.map(Number);
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  return luminance < 0.45 ? '#fff' : color;
}

// Chart.js 2 tooltip legend marks are squares. Draw a line in the line color instead.
function installTooltipLineSwatch() {
  const proto = (Chart as any).Tooltip?.prototype;
  if (!proto) {
    return;
  }
  if (!proto.__prismLineSwatchOriginal) {
    proto.__prismLineSwatchOriginal = proto.drawBody;
  }
  const original = proto.__prismLineSwatchOriginal;
  proto.drawBody = function drawLineSwatchBody(
    this: {
      _chart?: { options?: { tooltips?: { lineSwatch?: boolean } } };
    },
    pt: unknown,
    vm: unknown,
    ctx: CanvasRenderingContext2D,
  ) {
    if (!this._chart?.options?.tooltips?.lineSwatch) {
      return original.call(this, pt, vm, ctx);
    }
    const fillRect = ctx.fillRect;
    const strokeRect = ctx.strokeRect;
    const fillText = ctx.fillText;
    let line: { x: number; y: number; w: number; color: string } | null = null;
    ctx.fillRect = () => undefined;
    ctx.strokeRect = (x, y, w, h) => {
      line = { x, y: y + h / 2, w, color: String(ctx.strokeStyle) };
    };
    ctx.fillText = (text, x, y, maxWidth) => {
      if (line) {
        ctx.save();
        ctx.strokeStyle = tooltipLineColor(line.color);
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(line.x, line.y);
        ctx.lineTo(line.x + line.w, line.y);
        ctx.stroke();
        ctx.restore();
        line = null;
      }
      fillText.call(ctx, text, x, y, maxWidth);
    };
    try {
      return original.call(this, pt, vm, ctx);
    } finally {
      ctx.fillRect = fillRect;
      ctx.strokeRect = strokeRect;
      ctx.fillText = fillText;
    }
  };
}

installTooltipLineSwatch();

const forecastWindow = ForecastWindowPerCountry.mozambique;
const SEVERITY_ORDER: AAFloodSeverityKey[] = ['bankfull', 'moderate', 'severe'];
const TABLE_SEVERITY_ORDER: AAFloodSeverityKey[] = [
  'severe',
  'moderate',
  'bankfull',
];
const BANKFULL_RADIO = '#E6B400';
const SEVERITY_NAME: Record<AAFloodSeverityKey, string> = {
  bankfull: 'Bankfull',
  moderate: 'Moderate',
  severe: 'Severe',
};

/** Discharge for a severity this phase monitors. Undefined when it does not. */
function monitoredDischarge(
  combo: FloodTriggerCombination | undefined,
  fallback: number | undefined,
): number | undefined {
  if (!combo) {
    return undefined;
  }
  const value = combo.dischargeThreshold ?? fallback;
  return value != null && Number.isFinite(value) ? value : undefined;
}

function statusChipStyle(level: AAFloodRiskLevelType, selected: boolean) {
  const color = getFloodRiskColor(level);
  const darkText = level === 'Bankfull' || level === 'Not exceeded';
  const border = level === 'Bankfull' ? '#FFF503' : color;
  return {
    backgroundColor: selected ? color : '#fff',
    color: darkText ? '#101010' : selected ? '#fff' : color,
    borderColor: border,
  };
}

type ProbabilityPoint = {
  time: string;
  bankfullPercentage: number;
  moderatePercentage: number;
  severePercentage: number;
};

function windowIndexBounds(
  points: { time: string }[],
  combo: FloodTriggerCombination | null,
): { beginIdx: number; endIdx: number } {
  let beginIdx = -1;
  let endIdx = -1;
  if (!combo) {
    return { beginIdx, endIdx };
  }
  points.forEach((point, idx) => {
    if (
      isForecastDateInWindow(point.time, combo.windowBegin, combo.windowEnd)
    ) {
      if (beginIdx < 0) {
        beginIdx = idx;
      }
      endIdx = idx;
    }
  });
  return { beginIdx, endIdx };
}

function combinationProbabilityData(
  sorted: ProbabilityPoint[],
  labels: string[],
  visible: FloodTriggerCombination[],
  translate: (key: string) => string,
) {
  const percentage: Record<AAFloodSeverityKey, number[]> = {
    bankfull: sorted.map(point => point.bankfullPercentage),
    moderate: sorted.map(point => point.moderatePercentage),
    severe: sorted.map(point => point.severePercentage),
  };
  const flatWindow = (combo: FloodTriggerCombination, value: number | null) => {
    const { beginIdx, endIdx } = windowIndexBounds(sorted, combo);
    return percentage.bankfull.map((_value, idx) =>
      beginIdx >= 0 && idx >= beginIdx && idx <= endIdx ? (value ?? NaN) : NaN,
    );
  };
  const thresholdName: Record<AAFloodSeverityKey, string> = {
    bankfull: 'Bankfull threshold',
    moderate: 'Moderate threshold',
    severe: 'Severe threshold',
  };
  const meanName: Record<AAFloodSeverityKey, string> = {
    bankfull: 'Bankfull mean (window)',
    moderate: 'Moderate mean (window)',
    severe: 'Severe mean (window)',
  };
  const datasets: any[] = [];
  const thresholdIndex: Partial<Record<AAFloodSeverityKey, number>> = {};
  visible.forEach(combo => {
    thresholdIndex[combo.severity] = datasets.length;
    const color = AAFloodColors.chart[combo.severity];
    datasets.push({
      label: translate(thresholdName[combo.severity]),
      data: Array.from({ length: labels.length }, () => combo.trigger),
      borderColor: color.solid,
      backgroundColor: 'transparent',
      borderWidth: 2,
      borderDash: [6, 6],
      pointRadius: 0,
      fill: false,
    });
  });
  visible.forEach(combo => {
    const color = AAFloodColors.chart[combo.severity];
    datasets.push({
      label: translate(SEVERITY_NAME[combo.severity]),
      data: percentage[combo.severity],
      borderColor: color.solid,
      backgroundColor: color.solid,
      borderWidth: 2,
      showLine: false,
      pointRadius: 3,
      fill: false,
    });
  });
  visible.forEach(combo => {
    const color = AAFloodColors.chart[combo.severity];
    datasets.push({
      label: translate(meanName[combo.severity]),
      data: flatWindow(combo, combo.avgProbability),
      borderColor: color.solid,
      backgroundColor: 'transparent',
      borderWidth: 2,
      pointRadius: 0,
      fill: false,
    });
  });
  const fillCombo = [...visible]
    .filter(combo => combo.exceeded)
    .sort((a, b) => combinationRank(b) - combinationRank(a))[0];
  if (fillCombo && thresholdIndex[fillCombo.severity] !== undefined) {
    datasets.push({
      label: translate(`${SEVERITY_NAME[fillCombo.severity]} mean fill`),
      excludeFromTable: true,
      data: flatWindow(fillCombo, fillCombo.avgProbability),
      borderColor: 'rgba(0,0,0,0)',
      backgroundColor: AAFloodColors.chart[fillCombo.severity].fill,
      borderWidth: 0,
      pointRadius: 0,
      fill: thresholdIndex[fillCombo.severity],
    });
  }
  return { labels, datasets };
}

const stationChartsSx = {
  container: {
    position: 'fixed',
    top: '56px',
    left: TABLE_WIDTH + 16,
    width: CHART_WIDTH,
    marginLeft: '2rem',
    height: 'calc(100vh - 130px)',
    maxHeight: 'calc(100vh - 130px)',
    // Above the left drawer so the panel can never hide it, and under the
    // nav bar (drawer + 1). The map legend is portaled below appBar.
    zIndex: (theme: Theme) => theme.zIndex.drawer,
    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.15)',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  } satisfies SxProps<Theme>,
  containerFit: {
    height: 'auto',
    maxHeight: 'calc(100vh - 130px)',
  } satisfies SxProps<Theme>,
  paper: {
    height: '100%',
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  } satisfies SxProps<Theme>,
  paperFit: {
    height: 'auto',
  } satisfies SxProps<Theme>,
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '1rem 1rem 0 1rem',
  } satisfies SxProps<Theme>,
  title: {
    fontWeight: 700,
    fontSize: '1.375rem',
    color: '#101010',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    lineHeight: 1.2,
  } satisfies SxProps<Theme>,
  closeButton: {
    marginTop: '-1rem',
  } satisfies SxProps<Theme>,
  tabs: {
    minHeight: '34px',
    borderBottom: '1px solid #D4D4D4',
    display: 'flex',
    gap: '4px',
    margin: '0 1rem',
  } satisfies SxProps<Theme>,
  tab: {
    border: '1px solid #D4D4D4',
    borderBottom: 'none',
    borderRadius: '4px 4px 0 0',
    fontSize: '12px',
    color: '#000',
    textTransform: 'none',
    background: '#F1F1F1',
    minWidth: '150px',
  } satisfies SxProps<Theme>,
  selectedTab: {
    background: '#FFF',
    fontWeight: 'bold',
  } satisfies SxProps<Theme>,
  tabPanel: {
    flex: 1,
    minHeight: 0,
    margin: '0 1rem',
    border: '1px solid #D4D4D4',
    borderTop: 'none',
    padding: '0.5rem',
    overflow: 'auto',
  } satisfies SxProps<Theme>,
  tabPanelOpen: {
    flex: '0 1 auto',
    border: 'none',
    overflow: 'visible',
  } satisfies SxProps<Theme>,
  chartContainer: {
    height: '254px',
    position: 'relative',
  } satisfies SxProps<Theme>,
  chartTitle: {
    marginBottom: '1rem',
    fontWeight: 'bold',
    fontSize: '1rem',
  } satisfies SxProps<Theme>,
  noDataMessage: {
    textAlign: 'center',
    color: '#666',
    fontStyle: 'italic',
    padding: '2rem',
  } satisfies SxProps<Theme>,
  actionButtons: {
    flexShrink: 0,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '1.5rem',
    marginTop: 'auto',
    backgroundColor: cyanBlue,
  } satisfies SxProps<Theme>,
  actionButton: {
    textTransform: 'none',
    fontSize: '0.9rem',
    color: '#111',
    '& .MuiButton-startIcon': {
      color: '#111',
    },
    '&:hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    '&.Mui-disabled': {
      color: 'rgba(0, 0, 0, 0.38)',
    },
  } satisfies SxProps<Theme>,
  tableContainer: {
    height: '400px',
    overflow: 'auto',
    color: '#000',
  } satisfies SxProps<Theme>,
  tableCell: {
    fontSize: '0.8rem',
    padding: '8px',
    color: '#000000',
  } satisfies SxProps<Theme>,
  tableHeader: {
    fontWeight: 'bold',
    fontSize: '0.8rem',
    minWidth: '40px',
    backgroundColor: '#f5f5f5',
  } satisfies SxProps<Theme>,
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    zIndex: 10,
    flexDirection: 'column',
    gap: '1rem',
  } satisfies SxProps<Theme>,
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem',
  } satisfies SxProps<Theme>,
  statusChip: {
    fontFamily: CHART_FONT,
    fontSize: 14,
    fontWeight: 700,
    borderRadius: 999,
    padding: '5px 14px',
    lineHeight: 1.25,
    whiteSpace: 'nowrap',
    border: '1.5px solid transparent',
    cursor: 'pointer',
    color: '#101010',
  } satisfies SxProps<Theme>,
  comboTable: {
    marginTop: '0.25rem',
  } satisfies SxProps<Theme>,
  comboHeader: {
    fontWeight: 600,
    fontSize: '0.75rem',
    color: '#333',
    padding: '6px 8px',
  } satisfies SxProps<Theme>,
  comboCell: {
    fontSize: '0.8rem',
    padding: '4px 8px',
    color: '#111',
  } satisfies SxProps<Theme>,
  comboGap: {
    textTransform: 'capitalize',
  } satisfies SxProps<Theme>,
  chartSentence: {
    fontSize: '0.85rem',
    lineHeight: 1.35,
    color: '#222',
    margin: '0.25rem 0 0.5rem',
    minHeight: '2.7em',
  } satisfies SxProps<Theme>,
  chartWindow: {
    fontSize: '0.8rem',
    fontWeight: 600,
    lineHeight: 1.3,
    textAlign: 'center',
    marginBottom: '0.25rem',
    minHeight: '1.3em',
  } satisfies SxProps<Theme>,
  chartLegend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '10px 14px',
    fontFamily: CHART_FONT,
    fontSize: 12,
    fontWeight: 400,
    color: '#4a4a4a',
    margin: '6px 0 0.35rem',
  } satisfies SxProps<Theme>,
  legendItem: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
  } satisfies SxProps<Theme>,
};

// (removed unused chartFillColor helper)

interface StationChartsProps {
  station: FloodStation;
  onClose?: () => void;
}

function StationCharts({ station, onClose }: StationChartsProps) {
  const { t } = useSafeTranslation();
  const dispatch = useDispatch();
  const floodState = useSelector(AAFloodDataSelector);
  const activeTab = floodState.stationDetailActiveTab === 1 ? 1 : 0;
  const viewMode = floodState.stationDetailViewMode ?? 'chart';
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadMenuAnchor, setDownloadMenuAnchor] =
    useState<null | HTMLElement>(null);
  const [phaseSelection, setPhaseSelection] = useState<{
    statusKey: string;
    phase: AAFloodPhase;
    severities: AAFloodSeverityKey[];
  }>({ statusKey: '', phase: 'activation', severities: [] });
  const hydrographChartRef = useRef<Line>(null);
  const probabilityChartRef = useRef<Line>(null);

  if (!station) {
    return null;
  }

  const stationKey = floodStationKey(station.station_id, station.station_name);
  const probs = floodState.probabilitiesData[stationKey];
  const stationSummary = floodState.stationSummaryData
    ? floodState.stationSummaryData[stationKey]
    : undefined;
  const parsedStatus = parseFloodStatus(
    stationSummary?.floodStatus || stationSummary?.trigger_status,
  );
  const activeCombination = stationSummary?.combinations?.find(
    combo => `${combo.phase}_${combo.severity}` === parsedStatus.id,
  );
  const statusKey = `${stationKey}|${floodState.selectedDate ?? ''}|${parsedStatus.id}`;
  const selectionReady = phaseSelection.statusKey === statusKey;
  const viewPhase = selectionReady
    ? phaseSelection.phase
    : defaultChartPhase(parsedStatus, stationSummary?.combinations);
  const phaseCombinations = (stationSummary?.combinations ?? []).filter(
    combo => combo.phase === viewPhase,
  );
  const visibleSeverities = selectionReady
    ? phaseSelection.severities
    : [defaultSeverity(stationSummary?.combinations, viewPhase)];
  const visibleCombinations = SEVERITY_ORDER.map(severity =>
    phaseCombinations.find(combo => combo.severity === severity),
  ).filter(
    (combo): combo is FloodTriggerCombination =>
      combo != null && visibleSeverities.includes(combo.severity),
  );
  const highlighted =
    [...visibleCombinations].sort(
      (a, b) => combinationRank(b) - combinationRank(a),
    )[0] ?? null;
  const usesCombinationWindows = Boolean(stationSummary?.combinations?.length);
  // Legacy dates have no phase: no toggle, no phase name in the window title.
  const isLegacySummary = Boolean(stationSummary?.legacy);

  const selectPhase = (phase: AAFloodPhase) => {
    setPhaseSelection({
      statusKey,
      phase,
      severities: [defaultSeverity(stationSummary?.combinations, phase)],
    });
  };
  const selectSeverity = (severity: AAFloodSeverityKey) => {
    if (visibleSeverities.length === 1 && visibleSeverities[0] === severity) {
      return;
    }
    setPhaseSelection({
      statusKey,
      phase: viewPhase,
      severities: [severity],
    });
  };

  // Prepare hydrograph data using fetched forecast (discharge) data
  const hydrographData = useMemo(() => {
    const forecast = floodState.forecastData[stationKey] || [];
    if (!forecast.length) {
      return null;
    }

    // Use valid_time dates for x-axis labels (same as probability format)
    const labels = forecast.map(
      p => getFormattedDate(p.time, 'shortDayFirst') as string,
    );
    // Guard against missing or empty probs array
    if (!probs || !Array.isArray(probs) || probs.length === 0) {
      return null;
    }
    const { thresholdBankfull, thresholdModerate, thresholdSevere } = probs[0];
    const dischargeFallback: Record<AAFloodSeverityKey, number> = {
      bankfull: thresholdBankfull,
      moderate: thresholdModerate,
      severe: thresholdSevere,
    };
    const shownSeverities = usesCombinationWindows
      ? SEVERITY_ORDER.filter(
          severity =>
            visibleSeverities.includes(severity) &&
            monitoredDischarge(
              phaseCombinations.find(item => item.severity === severity),
              dischargeFallback[severity],
            ) != null,
        )
      : SEVERITY_ORDER;
    const thresholdLabel: Record<AAFloodSeverityKey, string> = {
      bankfull: t('Bankfull threshold'),
      moderate: t('Moderate threshold'),
      severe: t('Severe threshold'),
    };

    const membersCount = forecast[0]?.ensemble_members?.length || 0;
    const ensembleDatasets = Array.from(
      { length: membersCount },
      (_v, mIdx) => ({
        label: `Member ${mIdx + 1}`,
        data: forecast.map(fp => fp.ensemble_members[mIdx] ?? 0),
        borderColor: AAFloodColors.chart.ensemble.border,
        backgroundColor: 'transparent',
        borderWidth: 1,
        pointRadius: 0,
        pointStyle: 'line' as const,
        hoverRadius: 0,
        fill: false,
        tension: 0.35,
      }),
    );

    const meanSeries = forecast.map(p => {
      const arr = p.ensemble_members || [];
      if (!arr.length) {
        return 0;
      }
      const avg = arr.reduce((s, v) => s + v, 0) / arr.length;
      // round to 2 decimal places
      return Math.round(avg * 100) / 100;
    });
    const meanDataset = {
      label: t('Ensemble Mean'),
      data: meanSeries,
      borderColor: AAFloodColors.chart.ensemble.mean,
      backgroundColor: 'transparent',
      borderWidth: 2,
      pointRadius: 0,
      pointStyle: 'line' as const,
      fill: false,
      tension: 0.4,
    };
    const thresholdDatasets = shownSeverities.map(severity => {
      const combo = phaseCombinations.find(item => item.severity === severity);
      const value =
        monitoredDischarge(combo, dischargeFallback[severity]) ??
        dischargeFallback[severity];
      return {
        label: thresholdLabel[severity],
        severity,
        data: Array.from({ length: labels.length }, () => value),
        borderColor: AAFloodColors.chart[severity].solid,
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderDash: [6, 6],
        pointRadius: 0,
        pointStyle: 'line' as const,
      };
    });

    return {
      labels,
      datasets: usesCombinationWindows
        ? [...ensembleDatasets, meanDataset, ...thresholdDatasets]
        : [meanDataset, ...thresholdDatasets, ...ensembleDatasets],
    };
  }, [
    floodState.forecastData,
    stationKey,
    probs,
    t,
    usesCombinationWindows,
    visibleSeverities,
    phaseCombinations,
  ]);

  // Prepare trigger probability data from fetched probabilities
  const sortedData = sortBy(probs, p => new Date(p.time).getTime());
  const labels = sortedData.map(
    d => getFormattedDate(d.time, 'shortDayFirst') as string,
  );

  const legacyWindow = usesCombinationWindows
    ? windowIndexBounds(sortedData, highlighted)
    : { beginIdx: forecastWindow.start - 1, endIdx: forecastWindow.end - 1 };
  const { beginIdx } = legacyWindow;
  const { endIdx } = legacyWindow;
  const leadTimes = sortedData.map(point => point.time);
  const windowStartDay =
    beginIdx >= 0
      ? forecastLeadDay(leadTimes, sortedData[beginIdx].time)
      : undefined;
  const windowEndDay =
    endIdx >= 0
      ? forecastLeadDay(leadTimes, sortedData[endIdx].time)
      : undefined;

  const triggerProbabilityData = useMemo(() => {
    if (!probs || probs.length === 0) {
      return null;
    }
    if (usesCombinationWindows) {
      return combinationProbabilityData(
        sortedData,
        labels,
        visibleCombinations,
        key => String(t(key)),
      );
    }

    const bankfullSeries = sortedData.map(d => d.bankfullPercentage);
    const moderateSeries = sortedData.map(d => d.moderatePercentage);
    const severeSeries = sortedData.map(d => d.severePercentage);

    // Legacy files: means from the single window. New files: the active combination only.
    const meanFor = (
      severity: 'bankfull' | 'moderate' | 'severe',
      legacy: number | undefined,
    ): number | null => {
      if (!usesCombinationWindows) {
        return legacy ?? 0;
      }
      if (activeCombination?.severity !== severity) {
        return null;
      }
      return activeCombination.avgProbability;
    };
    const bankfullMean = meanFor(
      'bankfull',
      stationSummary?.avg_bankfull_percentage,
    );
    const moderateMean = meanFor(
      'moderate',
      stationSummary?.avg_moderate_percentage,
    );
    const severeMean = meanFor('severe', stationSummary?.avg_severe_percentage);

    // Build flat series over the window only (NaN elsewhere)
    const flatWindowSeries = (value: number | null) =>
      bankfullSeries.map((_v, idx) =>
        beginIdx >= 0 && endIdx >= 0 && idx >= beginIdx && idx <= endIdx
          ? (value ?? NaN)
          : NaN,
      );

    // New files trust the pipeline status. Legacy files still compare mean > trigger.
    const bankfullExceeded = usesCombinationWindows
      ? activeCombination?.severity === 'bankfull'
      : typeof stationSummary?.trigger_bankfull === 'number' &&
        (bankfullMean ?? 0) > stationSummary.trigger_bankfull;
    const moderateExceeded = usesCombinationWindows
      ? activeCombination?.severity === 'moderate'
      : typeof stationSummary?.trigger_moderate === 'number' &&
        (moderateMean ?? 0) > stationSummary.trigger_moderate;
    const severeExceeded = usesCombinationWindows
      ? activeCombination?.severity === 'severe'
      : typeof stationSummary?.trigger_severe === 'number' &&
        (severeMean ?? 0) > stationSummary.trigger_severe;
    const thresholdFillIndex = usesCombinationWindows
      ? 0
      : (() => {
          if (severeExceeded) {
            return 2;
          }
          if (moderateExceeded) {
            return 1;
          }
          return 0;
        })();

    const fillDatasets: any[] = (() => {
      if (severeExceeded) {
        return [
          {
            label: t('Severe mean fill'),
            data: flatWindowSeries(severeMean),
            borderColor: 'rgba(0,0,0,0)',
            backgroundColor: 'rgba(230, 55, 1, 0.25)',
            borderWidth: 0,
            pointRadius: 0,
            fill: thresholdFillIndex,
            tension: 0,
            lineTension: 0,
          },
        ];
      }
      if (moderateExceeded) {
        return [
          {
            label: t('Moderate mean fill'),
            data: flatWindowSeries(moderateMean),
            borderColor: 'rgba(0,0,0,0)',
            backgroundColor: 'rgba(255, 140, 33, 0.25)',
            borderWidth: 0,
            pointRadius: 0,
            fill: thresholdFillIndex,
            tension: 0,
            lineTension: 0,
          },
        ];
      }
      if (bankfullExceeded) {
        return [
          {
            label: t('Bankfull mean fill'),
            data: flatWindowSeries(bankfullMean),
            borderColor: 'rgba(0,0,0,0)',
            backgroundColor: 'rgba(255, 204, 0, 0.25)',
            borderWidth: 0,
            pointRadius: 0,
            fill: thresholdFillIndex,
            tension: 0,
            lineTension: 0,
          },
        ];
      }
      return [];
    })();

    const thresholdColor = {
      bankfull: 'rgba(255, 204, 0, 0.8)',
      moderate: 'rgba(255, 140, 33, 0.8)',
      severe: 'rgba(230, 55, 1, 0.8)',
    };
    const thresholdLabel = {
      bankfull: t('Bankfull'),
      moderate: t('Moderate'),
      severe: t('Severe'),
    };
    const legacyThresholds = [
      stationSummary?.trigger_bankfull !== undefined && {
        severity: 'bankfull' as const,
        value: stationSummary!.trigger_bankfull as number,
      },
      stationSummary?.trigger_moderate !== undefined && {
        severity: 'moderate' as const,
        value: stationSummary!.trigger_moderate as number,
      },
      stationSummary?.trigger_severe !== undefined && {
        severity: 'severe' as const,
        value: stationSummary!.trigger_severe as number,
      },
    ].filter(Boolean) as {
      severity: 'bankfull' | 'moderate' | 'severe';
      value: number;
    }[];
    const activeThresholds =
      usesCombinationWindows && typeof activeCombination?.trigger === 'number'
        ? [
            {
              severity: activeCombination.severity,
              value: activeCombination.trigger,
            },
          ]
        : legacyThresholds;
    const shownThresholds = usesCombinationWindows
      ? activeThresholds
      : legacyThresholds;
    const thresholdDatasets = shownThresholds.map(item => ({
      label: `${thresholdLabel[item.severity]} ${t('threshold')}`,
      data: Array.from({ length: labels.length }, () => item.value),
      borderColor: thresholdColor[item.severity],
      backgroundColor: 'transparent',
      borderWidth: 2,
      borderDash: [6, 6],
      pointRadius: 0,
      fill: false,
    }));

    return {
      labels,
      datasets: [
        ...thresholdDatasets,
        // Normal lines (no fill)
        {
          label: t('Bankfull'),
          data: bankfullSeries,
          borderColor: AAFloodColors.chart.bankfull.transparent,
          backgroundColor: AAFloodColors.chart.bankfull.transparent,
          borderWidth: 2,
          showLine: false,
          pointRadius: 3,
          fill: false,
          tension: 0,
          lineTension: 0,
        },
        {
          label: t('Moderate'),
          data: moderateSeries,
          borderColor: AAFloodColors.chart.moderate.transparent,
          backgroundColor: AAFloodColors.chart.moderate.transparent,
          borderWidth: 2,
          showLine: false,
          pointRadius: 3,
          fill: false,
          tension: 0,
          lineTension: 0,
        },
        {
          label: t('Severe'),
          data: severeSeries,
          borderColor: AAFloodColors.chart.severe.transparent,
          backgroundColor: AAFloodColors.chart.severe.transparent,
          borderWidth: 2,
          showLine: false,
          pointRadius: 3,
          fill: true,
          tension: 0,
          lineTension: 0,
        },
        // Mean lines over window only (no fill)
        {
          label: t('Bankfull mean (window)'),
          data: flatWindowSeries(bankfullMean),
          borderColor: AAFloodColors.chart.bankfull.solid,
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          tension: 0,
          lineTension: 0,
        },
        {
          label: t('Moderate mean (window)'),
          data: flatWindowSeries(moderateMean),
          borderColor: AAFloodColors.chart.moderate.solid,
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          tension: 0,
          lineTension: 0,
        },
        {
          label: t('Severe mean (window)'),
          data: flatWindowSeries(severeMean),
          borderColor: AAFloodColors.chart.severe.solid,
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          tension: 0,
          lineTension: 0,
        },
        // Conditional mean-to-threshold fill: include only highest severity exceeded
        ...fillDatasets,
      ],
    };
  }, [
    probs,
    stationSummary,
    sortedData,
    t,
    labels,
    beginIdx,
    endIdx,
    usesCombinationWindows,
    activeCombination,
    visibleCombinations,
  ]);

  const hydrographOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      elements: {
        point: {
          // Improve hoverability without showing points
          hitRadius: 8,
        },
      },
      tooltips: {
        mode: 'index' as const,
        intersect: false,
        lineSwatch: true,
        // Hide ensemble members from tooltips
        filter: (tooltipItem: any, data: any) => {
          const datasetLabel = String(
            data?.datasets?.[tooltipItem.datasetIndex]?.label ?? '',
          );
          return !/^Member\s\d+$/i.test(datasetLabel);
        },
        callbacks: {
          // Add min and max values to the tooltip
          afterBody: (items: any[]) => {
            if (!items || !items.length) {
              return [] as string[];
            }
            const idx = items[0].index as number;
            const p = (floodState.forecastData[stationKey] || [])[idx];
            const arr: number[] = p?.ensemble_members || [];
            if (!arr.length) {
              return [] as string[];
            }
            const min = Math.min(...arr).toFixed(2);
            const max = Math.max(...arr).toFixed(2);
            return [
              `${String(t('Min'))}: ${min}`,
              `${String(t('Max'))}: ${max}`,
            ];
          },
        },
      },
      legend: {
        position: 'right' as const,
        labels: {
          usePointStyle: true,
          boxWidth: 12,
          padding: 15,
          fontSize: 11,
          // Hide ensemble members from legend using the dataset label
          filter: (legendItem: any, chartData: any) => {
            const datasetLabel = String(
              chartData?.datasets?.[legendItem.datasetIndex]?.label ?? '',
            );
            return !/^Member\s\d+$/i.test(datasetLabel);
          },
        },
      },
      scales: {
        xAxes: [
          {
            display: true,
            scaleLabel: {
              display: false,
            },
            ticks: { maxRotation: 0, autoSkip: true },
          },
        ],
        yAxes: [
          {
            display: true,
            ticks: { beginAtZero: true },
            scaleLabel: {
              display: true,
              labelString: t('River Discharge (m³/s)'),
            },
          },
        ],
      },
    }),
    [t, floodState.forecastData, stationKey],
  );

  const forecastSeries = floodState.forecastData[stationKey] || [];
  const selectedWindow = windowIndexBounds(forecastSeries, highlighted);
  const probabilityByDay = new Map(
    (probs ?? []).map(point => [point.time.slice(0, 10), point]),
  );
  const selectedSeverity = highlighted?.severity ?? visibleSeverities[0];
  const dailyValues = forecastSeries.map(point => {
    const match = probabilityByDay.get(point.time.slice(0, 10));
    if (!match || !selectedSeverity) {
      return null;
    }
    const field = {
      bankfull: match.bankfullPercentage,
      moderate: match.moderatePercentage,
      severe: match.severePercentage,
    }[selectedSeverity];
    return field;
  });
  const phaseExceeded = phaseCombinations.some(combo => combo.exceeded);
  const chartSentence = (() => {
    if (!highlighted || highlighted.trigger == null) {
      return phaseExceeded
        ? t('Select a severity to see its threshold and daily exceedance.')
        : t('No scored window reaches its trigger.');
    }
    const above =
      highlighted.exceeded || highlighted.avgProbability >= highlighted.trigger;
    return t(
      above
        ? '{{percent}}% of the ensemble exceeds the {{severity}} threshold on average across {{start}} – {{end}}, above the {{trigger}}% trigger.'
        : '{{percent}}% of the ensemble exceeds the {{severity}} threshold on average across {{start}} – {{end}}, below the {{trigger}}% trigger.',
      {
        percent: highlighted.avgProbability.toFixed(1),
        severity: t(SEVERITY_NAME[highlighted.severity]),
        start: dayMon(highlighted.windowBegin),
        end: dayMon(highlighted.windowEnd),
        trigger: highlighted.trigger.toFixed(1),
      },
    );
  })();
  const chartWindowTitle = !highlighted
    ? ''
    : isLegacySummary
      ? t('Window {{start}} – {{end}}', {
          start: dayMon(highlighted.windowBegin),
          end: dayMon(highlighted.windowEnd),
        })
      : t('{{phase}} window {{start}} – {{end}}', {
          phase: t(
            highlighted.phase === 'activation' ? 'Activation' : 'Readiness',
          ),
          start: dayMon(highlighted.windowBegin),
          end: dayMon(highlighted.windowEnd),
        });

  const combinedOptions = useMemo(() => {
    const gap =
      highlighted?.trigger == null
        ? null
        : highlighted.trigger - highlighted.avgProbability;
    const met = Boolean(highlighted?.exceeded);
    const dailyExceedance: DailyExceedance | undefined =
      selectedSeverity && highlighted
        ? {
            values: dailyValues,
            dates: forecastSeries.map(point => dayMon(point.time)),
            beginIdx: selectedWindow.beginIdx,
            endIdx: selectedWindow.endIdx,
            met,
            chipFill: selectedSeverity
              ? AAFloodColors.chart[selectedSeverity].solid
              : undefined,
            chipInk: selectedSeverity === 'bankfull' ? '#1a1a1a' : '#fff',
            status: met
              ? t('Met')
              : gap != null
                ? t('{{gap}} to go', { gap: gap.toFixed(1) })
                : '',
            avg: t('Avg. {{percent}}%', {
              percent: highlighted.avgProbability.toFixed(1),
            }),
            trigger:
              highlighted.trigger == null
                ? ''
                : t('trigger {{percent}}%', {
                    percent: highlighted.trigger.toFixed(1),
                  }),
          }
        : undefined;
    const dischargeFallback: Record<AAFloodSeverityKey, number | undefined> =
      probs?.[0]
        ? {
            bankfull: probs[0].thresholdBankfull,
            moderate: probs[0].thresholdModerate,
            severe: probs[0].thresholdSevere,
          }
        : {
            bankfull: undefined,
            moderate: undefined,
            severe: undefined,
          };
    const thresholdValue = highlighted
      ? monitoredDischarge(highlighted, dischargeFallback[highlighted.severity])
      : undefined;
    const thresholdCallout =
      highlighted && thresholdValue != null
        ? {
            value: thresholdValue,
            color:
              highlighted.severity === 'bankfull'
                ? BANKFULL_RADIO
                : AAFloodColors.chart[highlighted.severity].solid,
            text: `${t(`${SEVERITY_NAME[highlighted.severity]} threshold`)} ${Math.round(thresholdValue).toLocaleString('en-US')}`,
          }
        : undefined;

    return {
      ...hydrographOptions,
      legend: { display: false },
      layout: {
        padding: { bottom: 62, right: 18, left: 4 },
      },
      dailyExceedance,
      thresholdCallout,
      scales: {
        xAxes: [
          {
            display: true,
            offset: true,
            gridLines: { display: false },
            ticks: {
              display: false,
              fontFamily: CHART_FONT,
              fontSize: 12,
            },
          },
        ],
        yAxes: [
          {
            display: true,
            ticks: {
              beginAtZero: true,
              // Headroom so the threshold line and its label are not on the edge.
              ...(thresholdValue != null
                ? { suggestedMax: thresholdValue * 1.15 }
                : {}),
              fontFamily: CHART_FONT,
              fontSize: 12,
            },
            scaleLabel: {
              display: true,
              labelString: t('Discharge (m³/s)'),
              fontFamily: CHART_FONT,
              fontSize: 12,
            },
          },
        ],
      },
    };
  }, [
    hydrographOptions,
    selectedWindow.beginIdx,
    selectedWindow.endIdx,
    selectedSeverity,
    highlighted,
    dailyValues,
    forecastSeries,
    probs,
    t,
  ]);

  const probabilityOptions = useMemo(() => {
    if (!probs || probs.length === 0) {
      return hydrographOptions;
    }

    // Compute y-axis max rounded up to the next dizaine (multiple of 10)
    const triggerPcts = [
      stationSummary?.trigger_bankfull,
      stationSummary?.trigger_moderate,
      stationSummary?.trigger_severe,
      activeCombination?.trigger,
      ...(stationSummary?.combinations ?? []).flatMap(combo => [
        combo.trigger,
        combo.avgProbability,
      ]),
    ].filter((v): v is number => typeof v === 'number');
    const maxPct = Math.max(
      50,
      ...triggerPcts,
      ...probs.map(d =>
        Math.max(
          d.bankfullPercentage,
          d.moderatePercentage,
          d.severePercentage,
        ),
      ),
    );
    const maxTick = Math.ceil((maxPct + 10) / 10) * 10;

    const windowBeginLabel = labels[beginIdx];
    const windowEndLabel = labels[endIdx];
    const annotations = [
      ...(windowBeginLabel
        ? [
            {
              type: 'line',
              mode: 'vertical',
              scaleID: 'x-axis-0',
              value: windowBeginLabel,
              borderColor: AAFloodColors.annotation.forecastStart,
              borderDash: [4, 4],
              borderWidth: 1,
              label: {
                enabled: true,
                position: 'top',
                content: usesCombinationWindows
                  ? t('Day {{start}}–{{end}}', {
                      start: windowStartDay,
                      end: windowEndDay,
                    })
                  : t('{{day}}-day forecast', {
                      day: windowStartDay,
                    }),
                backgroundColor: 'rgba(0,0,0,0)',
                fontColor: AAFloodColors.annotation.forecastStart,
                xAdjust: usesCombinationWindows ? 28 : -50,
              },
            },
          ]
        : []),
      ...(windowEndLabel
        ? [
            {
              type: 'line',
              mode: 'vertical',
              scaleID: 'x-axis-0',
              value: windowEndLabel,
              borderColor: AAFloodColors.annotation.forecastEnd,
              borderDash: [4, 4],
              borderWidth: 1,
              label: {
                enabled: !usesCombinationWindows,
                position: 'top',
                content: t('{{day}}-day forecast', { day: windowEndDay }),
                backgroundColor: 'rgba(0,0,0,0)',
                fontColor: AAFloodColors.annotation.forecastEnd,
                xAdjust: -50,
              },
            },
          ]
        : []),
    ];

    return {
      responsive: true,
      maintainAspectRatio: false,
      legend: {
        display: false,
      },
      scales: {
        xAxes: [
          {
            gridLines: { display: false },
            scaleLabel: { display: false },
            ticks: { maxRotation: 0, autoSkip: true },
          },
        ],
        yAxes: [
          {
            ticks: {
              beginAtZero: true,
              max: maxTick,
            },
            scaleLabel: {
              display: usesCombinationWindows,
              labelString: t('Probability (%)'),
            },
          },
        ],
      },
      annotation: {
        drawTime: 'beforeDatasetsDraw',
        annotations,
      },
    } as any;
  }, [
    probs,
    stationSummary,
    labels,
    beginIdx,
    endIdx,
    t,
    hydrographOptions,
    windowStartDay,
    windowEndDay,
    activeCombination,
    usesCombinationWindows,
    viewPhase,
  ]);

  const handleTabChange = (newValue: number) => {
    dispatch(setAAFloodStationDetailActiveTab(newValue));
    dispatch(setAAFloodStationDetailViewMode('chart'));
  };

  const toggleViewMode = () => {
    dispatch(
      setAAFloodStationDetailViewMode(viewMode === 'chart' ? 'table' : 'chart'),
    );
  };

  const openDownloadMenu = (event: ReactMouseEvent<HTMLElement>) => {
    setDownloadMenuAnchor(event.currentTarget);
  };

  const closeDownloadMenu = () => setDownloadMenuAnchor(null);

  const downloadChart = () => {
    const chartRef =
      usesCombinationWindows || activeTab === 1
        ? hydrographChartRef
        : probabilityChartRef;
    const chartName = usesCombinationWindows
      ? 'Forecast'
      : activeTab === 1
        ? 'Hydrograph'
        : 'Trigger Probability';
    const { chartInstance } = chartRef.current ?? ({} as any);

    if (chartInstance && chartInstance.ctx) {
      const base64Image = chartInstance.toBase64Image();
      const link = document.createElement('a');
      link.setAttribute('href', base64Image);
      link.setAttribute('download', `${station.station_name}_${chartName}.png`);
      link.click();
    } else {
      console.error('Chart instance not available for download');
    }
  };

  const combinedTableData = useMemo(() => {
    if (!usesCombinationWindows || !forecastSeries.length) {
      return null;
    }
    const cell = (value: number | null | undefined, digits = 2) =>
      value == null || Number.isNaN(Number(value))
        ? '-'
        : Number(value).toFixed(digits);
    const percent = (value: number | null | undefined) =>
      value == null || Number.isNaN(Number(value))
        ? '-'
        : `${Number(value).toFixed(1)}%`;
    const comboFor = (severity: AAFloodSeverityKey) =>
      phaseCombinations.find(combo => combo.severity === severity);
    const thresholdFor = (severity: AAFloodSeverityKey) => {
      const combo = comboFor(severity);
      if (combo?.dischargeThreshold != null) {
        return combo.dischargeThreshold;
      }
      const point = probs?.[0];
      if (!point) {
        return null;
      }
      return {
        bankfull: point.thresholdBankfull,
        moderate: point.thresholdModerate,
        severe: point.thresholdSevere,
      }[severity];
    };
    const columnNames = [
      t('Date'),
      t('Ensemble Mean'),
      t('Min'),
      t('Max'),
      ...SEVERITY_ORDER.map(severity =>
        t(`${SEVERITY_NAME[severity]} threshold`),
      ),
      ...SEVERITY_ORDER.map(severity => t(SEVERITY_NAME[severity])),
      ...SEVERITY_ORDER.map(severity =>
        t(`${SEVERITY_NAME[severity]} mean (window)`),
      ),
    ];
    const tableValues = forecastSeries.map(point => {
      const members = point.ensemble_members || [];
      const mean = members.length
        ? members.reduce((sum, value) => sum + value, 0) / members.length
        : null;
      const day = point.time.slice(0, 10);
      const probability = probabilityByDay.get(day);
      const daily = {
        bankfull: probability?.bankfullPercentage,
        moderate: probability?.moderatePercentage,
        severe: probability?.severePercentage,
      };
      return [
        dayMon(point.time),
        cell(mean),
        cell(members.length ? Math.min(...members) : null),
        cell(members.length ? Math.max(...members) : null),
        ...SEVERITY_ORDER.map(severity => cell(thresholdFor(severity))),
        ...SEVERITY_ORDER.map(severity => percent(daily[severity])),
        ...SEVERITY_ORDER.map(severity => {
          const combo = comboFor(severity);
          if (
            !combo ||
            !isForecastDateInWindow(
              point.time,
              combo.windowBegin,
              combo.windowEnd,
            )
          ) {
            return '-';
          }
          return percent(combo.avgProbability);
        }),
      ];
    });
    return { columnNames, tableValues };
  }, [
    usesCombinationWindows,
    forecastSeries,
    phaseCombinations,
    probabilityByDay,
    probs,
    t,
  ]);

  const downloadTable = () => {
    const tableName = usesCombinationWindows
      ? 'Forecast'
      : activeTab === 1
        ? 'Hydrograph'
        : 'Trigger_Probability';
    const tableData = usesCombinationWindows
      ? combinedTableData
      : activeTab === 1
        ? hydrographTableData
        : triggerProbabilityTableData;

    if (tableData) {
      const csvContent = [
        tableData.columnNames.join(','),
        ...tableData.tableValues.map(row =>
          row.map(cell => `"${cell}"`).join(','),
        ),
      ].join('\n');

      const blob = new Blob([csvContent], {
        type: 'text/csv;charset=utf-8;',
      });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', `${station.station_name}_${tableName}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } else {
      console.error('Table data not available for download');
    }
  };

  const hydrographTableData = useMemo(() => {
    const fc = floodState.forecastData[stationKey] ?? [];
    const hd = hydrographData;

    if (!hd?.datasets?.length || !fc.length) {
      return null;
    }
    const ensembleMean = hd.datasets.find(
      dataset => dataset.label === t('Ensemble Mean'),
    );
    const thresholds = hd.datasets.filter(
      dataset => 'severity' in dataset && dataset.severity,
    );
    // get minimum and maximum ensemble member values
    const ensembleMin = fc.map(p =>
      p?.ensemble_members?.length
        ? Math.round(Math.min(...p.ensemble_members) * 100) / 100
        : null,
    );
    const ensembleMax = fc.map(p =>
      p?.ensemble_members?.length
        ? Math.round(Math.max(...p.ensemble_members) * 100) / 100
        : null,
    );
    // create hydrograph table
    const columns = [
      t('Day'),
      ensembleMean?.label || t('Ensemble Mean'),
      t('Min'),
      t('Max'),
      ...thresholds.map(dataset => dataset.label),
    ];

    const cell = (v: number | null | undefined) =>
      v === null || v === undefined || Number.isNaN(Number(v)) ? '-' : v;

    const rows = (hd.labels as string[]).map((label, i) => [
      label ?? '',
      cell(ensembleMean?.data?.[i]),
      cell(ensembleMin[i]),
      cell(ensembleMax[i]),
      ...thresholds.map(dataset => cell(dataset.data?.[i])),
    ]);

    return { columnNames: columns, tableValues: rows };
  }, [hydrographData, floodState.forecastData, stationKey, t]);

  const triggerProbabilityTableData = useMemo(() => {
    if (!triggerProbabilityData || !triggerProbabilityData.datasets) {
      return null;
    }

    // Filter out mean fill datasets from table view
    const tableDatasets = triggerProbabilityData.datasets.filter(
      dataset =>
        !dataset.excludeFromTable && !dataset.label?.includes('mean fill'),
    );

    const columnNames = [t('Date'), ...tableDatasets.map(d => d.label || '')];

    const tableValues = (triggerProbabilityData.labels as string[]).map(
      (rowLabel, rowIndex: number) => [
        rowLabel ?? '',
        ...tableDatasets.map(dataset => {
          const value = dataset.data?.[rowIndex];
          return value ? `${Number(value).toFixed(1)}%` : '-';
        }),
      ],
    );

    return {
      columnNames,
      tableValues,
    };
  }, [triggerProbabilityData, t]);

  const mount = (node: ReactElement) => createPortal(node, document.body);

  if (!floodState.probabilitiesData[stationKey]) {
    return mount(
      <Box sx={stationChartsSx.container}>
        <Paper sx={stationChartsSx.paper}>
          <Box sx={stationChartsSx.header}>
            <Typography sx={stationChartsSx.title}>
              {station.station_name}
            </Typography>
            {onClose && (
              <IconButton
                sx={stationChartsSx.closeButton}
                onClick={onClose}
                size="small"
              >
                <Close />
              </IconButton>
            )}
          </Box>
          <Box sx={stationChartsSx.tabPanel}>
            <Typography sx={stationChartsSx.noDataMessage}>
              {t('No historical data available for {{station}}', {
                station: station.station_name,
              })}
            </Typography>
          </Box>
        </Paper>
      </Box>,
    );
  }

  return mount(
    <Box
      sx={[
        stationChartsSx.container,
        usesCombinationWindows &&
          viewMode === 'chart' &&
          stationChartsSx.containerFit,
      ]}
    >
      <Paper
        sx={[
          stationChartsSx.paper,
          usesCombinationWindows &&
            viewMode === 'chart' &&
            stationChartsSx.paperFit,
        ]}
      >
        <Box sx={stationChartsSx.header}>
          <Box sx={stationChartsSx.titleRow}>
            <Typography sx={stationChartsSx.title}>
              {station.station_name}
            </Typography>
            {usesCombinationWindows && !isLegacySummary ? (
              (['activation', 'readiness'] as const).map(phase => {
                const level = phaseStatusLevel(
                  stationSummary?.combinations,
                  phase,
                );
                if (!level) {
                  return null;
                }
                const selected = viewPhase === phase;
                return (
                  <Box
                    component="button"
                    key={phase}
                    type="button"
                    sx={stationChartsSx.statusChip}
                    aria-pressed={selected}
                    onClick={() => selectPhase(phase)}
                    style={statusChipStyle(level, selected)}
                  >
                    {`${t(phase === 'activation' ? 'Active' : 'Readiness')} · ${t(level)}`}
                  </Box>
                );
              })
            ) : (
              <Box
                component="span"
                sx={stationChartsSx.statusChip}
                style={statusChipStyle(
                  parsedStatus.id ? parsedStatus.severity : 'Not exceeded',
                  true,
                )}
              >
                {parsedStatus.phase
                  ? `${t(
                      parsedStatus.phase === 'activation'
                        ? 'Active'
                        : 'Readiness',
                    )} · ${t(parsedStatus.id ? parsedStatus.severity : 'Not exceeded')}`
                  : t(parsedStatus.id ? parsedStatus.severity : 'Not exceeded')}
              </Box>
            )}
          </Box>
          {onClose && (
            <IconButton
              sx={stationChartsSx.closeButton}
              onClick={onClose}
              size="small"
            >
              <Close />
            </IconButton>
          )}
        </Box>

        {!usesCombinationWindows && (
          <Box sx={stationChartsSx.tabs}>
            <Button
              disableRipple
              sx={[
                stationChartsSx.tab,
                activeTab === 0 && stationChartsSx.selectedTab,
              ]}
              onClick={() => handleTabChange(0)}
            >
              {t('Trigger probability')}
            </Button>
            <Button
              disableRipple
              sx={[
                stationChartsSx.tab,
                activeTab === 1 && stationChartsSx.selectedTab,
              ]}
              onClick={() => handleTabChange(1)}
            >
              {t('Hydrograph')}
            </Button>
          </Box>
        )}

        <Box
          sx={[
            stationChartsSx.tabPanel,
            usesCombinationWindows && stationChartsSx.tabPanelOpen,
          ]}
        >
          {usesCombinationWindows && (
            <>
              {viewMode === 'chart' && (
                <>
                  <Typography sx={stationChartsSx.chartSentence}>
                    {chartSentence}
                  </Typography>
                  <Typography sx={stationChartsSx.chartWindow}>
                    {chartWindowTitle || '\u00a0'}
                  </Typography>
                  <Box sx={stationChartsSx.chartContainer}>
                    {hydrographData && (
                      <Line
                        ref={hydrographChartRef}
                        data={hydrographData}
                        options={combinedOptions as any}
                      />
                    )}
                  </Box>
                  <Box sx={stationChartsSx.chartLegend}>
                    <Box component="span" sx={stationChartsSx.legendItem}>
                      <span
                        style={{
                          width: 14,
                          height: 10,
                          background: 'rgba(0,0,0,0.08)',
                          display: 'inline-block',
                        }}
                      />
                      {t('Window')}
                    </Box>
                    <Box component="span" sx={stationChartsSx.legendItem}>
                      <span
                        style={{
                          width: 16,
                          borderTop: `2px dashed ${
                            selectedSeverity
                              ? AAFloodColors.chart[selectedSeverity].solid
                              : '#888'
                          }`,
                          display: 'inline-block',
                        }}
                      />
                      {t('Threshold')}
                    </Box>
                    <Box component="span" sx={stationChartsSx.legendItem}>
                      <span
                        style={{
                          width: 16,
                          borderTop: '2px solid rgba(0,0,0,0.25)',
                          display: 'inline-block',
                        }}
                      />
                      {t('Members')}
                    </Box>
                    <Box component="span" sx={stationChartsSx.legendItem}>
                      <span
                        style={{
                          width: 16,
                          borderTop: '2px solid #212121',
                          display: 'inline-block',
                        }}
                      />
                      {t('Ensemble Mean')}
                    </Box>
                    <Box component="span" sx={stationChartsSx.legendItem}>
                      <span
                        style={{
                          width: 14,
                          height: 10,
                          background: '#fb6a4a',
                          display: 'inline-block',
                        }}
                      />
                      {t('% above threshold')}
                    </Box>
                  </Box>
                </>
              )}
              {viewMode === 'table' && (
                <TableContainer sx={stationChartsSx.tableContainer}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        {combinedTableData?.columnNames.map(columnName => (
                          <TableCell
                            key={columnName}
                            sx={[
                              stationChartsSx.tableCell,
                              stationChartsSx.tableHeader,
                            ]}
                          >
                            {columnName}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {combinedTableData?.tableValues.map((row, rowIndex) => (
                        <TableRow key={`combined-row-${row[0] || rowIndex}`}>
                          {row.map((cellValue, cellIndex) => (
                            <TableCell
                              key={`combined-cell-${rowIndex}-${cellIndex}`}
                              sx={stationChartsSx.tableCell}
                            >
                              {cellValue}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </>
          )}
          {!usesCombinationWindows && activeTab === 1 && (
            <>
              <Box
                sx={stationChartsSx.chartContainer}
                style={{ display: viewMode === 'chart' ? 'block' : 'none' }}
              >
                {hydrographData && (
                  <Line
                    ref={hydrographChartRef}
                    data={hydrographData}
                    options={hydrographOptions as any}
                  />
                )}
                {isDownloading && (
                  <Box sx={stationChartsSx.loadingOverlay}>
                    <CircularProgress />
                    <Typography variant="body2">
                      {t('Preparing chart for download...')}
                    </Typography>
                  </Box>
                )}
              </Box>
              <TableContainer
                sx={stationChartsSx.tableContainer}
                key={`hydrograph-table-${station.station_name}`}
                style={{ display: viewMode === 'table' ? 'block' : 'none' }}
              >
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {hydrographTableData?.columnNames.map(columnName => (
                        <TableCell
                          key={columnName}
                          sx={[
                            stationChartsSx.tableCell,
                            stationChartsSx.tableHeader,
                          ]}
                        >
                          {columnName}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {hydrographTableData?.tableValues.map((row, rowIndex) => (
                      <TableRow key={`hydrograph-row-${row[0] || rowIndex}`}>
                        {row.map((cellValue, cellIndex) => (
                          <TableCell
                            key={`hydrograph-cell-${row[0] || rowIndex}-${cellIndex}`}
                            sx={stationChartsSx.tableCell}
                          >
                            {cellValue}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}

          {!usesCombinationWindows && activeTab === 0 && (
            <>
              <Box
                sx={stationChartsSx.chartContainer}
                style={{
                  display: viewMode === 'chart' ? 'block' : 'none',
                  height: usesCombinationWindows ? 280 : undefined,
                }}
              >
                {triggerProbabilityData && (
                  <Line
                    ref={probabilityChartRef}
                    data={triggerProbabilityData}
                    options={probabilityOptions as any}
                  />
                )}
                {isDownloading && (
                  <Box sx={stationChartsSx.loadingOverlay}>
                    <CircularProgress />
                    <Typography variant="body2">
                      {t('Preparing chart for download...')}
                    </Typography>
                  </Box>
                )}
              </Box>
              <TableContainer
                sx={stationChartsSx.tableContainer}
                key={`trigger-probability-table-${station.station_name}`}
                style={{ display: viewMode === 'table' ? 'block' : 'none' }}
              >
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {triggerProbabilityTableData?.columnNames.map(
                        columnName => (
                          <TableCell
                            key={columnName}
                            sx={[
                              stationChartsSx.tableCell,
                              stationChartsSx.tableHeader,
                            ]}
                          >
                            {columnName}
                          </TableCell>
                        ),
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody
                    key={`trigger-probability-table-body-${station.station_name}`}
                  >
                    {triggerProbabilityTableData?.tableValues.map(
                      (row, rowIndex) => (
                        <TableRow key={`probability-row-${row[0] || rowIndex}`}>
                          {row.map((cellValue, cellIndex) => (
                            <TableCell
                              key={`probability-cell-${row[0] || rowIndex}-${cellIndex}`}
                              sx={stationChartsSx.tableCell}
                            >
                              {cellValue}
                            </TableCell>
                          ))}
                        </TableRow>
                      ),
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
          {usesCombinationWindows && viewMode === 'chart' && (
            <TableContainer sx={stationChartsSx.comboTable}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={stationChartsSx.comboHeader}>
                      {t('Severity')}
                    </TableCell>
                    <TableCell sx={stationChartsSx.comboHeader}>
                      {t('Window')}
                    </TableCell>
                    <TableCell sx={stationChartsSx.comboHeader}>
                      {t('Trigger')}
                    </TableCell>
                    <TableCell sx={stationChartsSx.comboHeader}>
                      {t('Window average')}
                    </TableCell>
                    <TableCell sx={stationChartsSx.comboHeader}>
                      {t('Gap to trigger')}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {TABLE_SEVERITY_ORDER.map(severity => {
                    const combo = phaseCombinations.find(
                      item => item.severity === severity,
                    );
                    const checked = visibleSeverities.includes(severity);
                    const gap =
                      combo?.trigger == null
                        ? null
                        : combo.trigger - combo.avgProbability;
                    let gapText = '-';
                    if (
                      combo &&
                      (combo.exceeded || (gap != null && gap <= 0))
                    ) {
                      gapText = t('exceeded');
                    } else if (gap != null) {
                      gapText = t('{{gap}} to go', {
                        gap: gap.toFixed(1),
                      });
                    }
                    const mark =
                      severity === 'bankfull'
                        ? BANKFULL_RADIO
                        : AAFloodColors.chart[severity].solid;
                    const row = (
                      <TableRow
                        key={`${viewPhase}-${severity}`}
                        hover
                        onClick={() => selectSeverity(severity)}
                        style={{ cursor: 'pointer' }}
                      >
                        <TableCell sx={stationChartsSx.comboCell}>
                          <button
                            type="button"
                            aria-pressed={checked}
                            aria-label={t(SEVERITY_NAME[severity])}
                            onClick={() => selectSeverity(severity)}
                            style={{
                              width: 16,
                              height: 16,
                              boxSizing: 'border-box',
                              borderRadius: '50%',
                              border: `2px solid ${mark}`,
                              backgroundColor: '#fff',
                              padding: 0,
                              marginRight: 8,
                              verticalAlign: 'middle',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <span
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                backgroundColor: checked ? mark : 'transparent',
                              }}
                            />
                          </button>
                          {t(SEVERITY_NAME[severity])}
                        </TableCell>
                        <TableCell sx={stationChartsSx.comboCell}>
                          {combo?.windowBegin && combo.windowEnd
                            ? `${dayMon(combo.windowBegin)} – ${dayMon(combo.windowEnd)}`
                            : '-'}
                        </TableCell>
                        <TableCell sx={stationChartsSx.comboCell}>
                          {combo?.trigger == null
                            ? '-'
                            : `${combo.trigger.toFixed(1)}%`}
                        </TableCell>
                        <TableCell sx={stationChartsSx.comboCell}>
                          {combo ? `${combo.avgProbability.toFixed(1)}%` : '-'}
                        </TableCell>
                        <TableCell
                          sx={[
                            stationChartsSx.comboCell,
                            stationChartsSx.comboGap,
                          ]}
                        >
                          {gapText}
                        </TableCell>
                      </TableRow>
                    );
                    if (combo) {
                      return row;
                    }
                    return (
                      <Tooltip
                        key={`${viewPhase}-${severity}`}
                        title={t(
                          'A {{threshold}} is not established for this station',
                          {
                            threshold: String(
                              t(`${SEVERITY_NAME[severity]} threshold`),
                            ).toLocaleLowerCase(),
                          },
                        )}
                        placement="top"
                        arrow
                      >
                        {row}
                      </Tooltip>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>

        <Box sx={stationChartsSx.actionButtons}>
          <Button
            sx={stationChartsSx.actionButton}
            type="button"
            startIcon={<TableChart />}
            onClick={toggleViewMode}
          >
            {viewMode === 'chart' ? t('View table') : t('View chart')}
          </Button>
          <Button
            sx={stationChartsSx.actionButton}
            type="button"
            startIcon={
              isDownloading ? (
                <CircularProgress size={16} style={{ color: '#111' }} />
              ) : (
                <GetApp />
              )
            }
            onClick={openDownloadMenu}
            disabled={isDownloading}
          >
            {isDownloading ? t('Downloading...') : t('Download')}
          </Button>
          <Menu
            anchorEl={downloadMenuAnchor}
            keepMounted
            open={Boolean(downloadMenuAnchor)}
            onClose={closeDownloadMenu}
          >
            <MenuItem
              onClick={async () => {
                if (isDownloading) {
                  return;
                }
                setIsDownloading(true);
                closeDownloadMenu();
                await downloadChart();
                setIsDownloading(false);
              }}
            >
              {t('Download PNG')}
            </MenuItem>
            <MenuItem
              onClick={async () => {
                if (isDownloading) {
                  return;
                }
                setIsDownloading(true);
                closeDownloadMenu();
                await downloadTable();
                setIsDownloading(false);
              }}
            >
              {t('Download CSV')}
            </MenuItem>
          </Menu>
        </Box>
      </Paper>
    </Box>,
  );
}

export default StationCharts;
