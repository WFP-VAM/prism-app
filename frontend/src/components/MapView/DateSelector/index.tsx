import 'react-datepicker/dist/react-datepicker.css';

import {
  Button,
  createStyles,
  Grid,
  makeStyles,
  Theme,
  useMediaQuery,
  useTheme,
} from '@material-ui/core';
import { ChevronLeft, ChevronRight } from '@material-ui/icons';
import { getTimelineOffset } from 'components/MapView/LeftPanel/AnticipatoryActionPanel/AnticipatoryActionDroughtPanel/utils/countryConfig';
import {
  AnticipatoryAction,
  DateItem,
  DateRangeType,
  DisplayDateTimestamp,
  Panel,
  SelectedDateTimestamp,
} from 'config/types';
import { isAnticipatoryActionLayer, isWindowedDates } from 'config/utils';
import { getAAConfig } from 'context/anticipatoryAction/config';
import { leftPanelTabValueSelector } from 'context/leftPanelStateSlice';
import { RootState } from 'context/store';
import { format } from 'date-fns';
import { locales, useSafeTranslation } from 'i18n';
import { findIndex, get } from 'lodash';
import {
  type FC,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import DatePicker from 'react-datepicker';
import { createPortal } from 'react-dom';
import Draggable, { DraggableEvent } from 'react-draggable';
import { useSelector } from 'react-redux';
import {
  datesAreEqualWithoutTime,
  dateStrToUpperCase,
  dateWithoutTime,
  getFormattedDate,
  latestSelectableDate,
  pickerDateToUtcNoon,
  pickerDayKey,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';
import useLayers from 'utils/layers-utils';
import { DateFormat } from 'utils/name-utils';
import { getRequestDate } from 'utils/server-utils';
import { useUrlHistory } from 'utils/url-utils';
import { useMapState } from 'utils/useMapState';

import { oneDayInMs } from '../LeftPanel/utils';
import DateSelectorInput from './DateSelectorInput';
import TickSvg from './tick.svg';
import TimelineItems from './TimelineItems';
import {
  DateCompatibleLayerWithDateItems,
  findDateIndex,
  findMatchingDateBetweenLayers,
  getDefaultCompatibleDate,
  TIMELINE_ITEM_WIDTH,
} from './utils';

type Point = {
  x: number;
  y: number;
};

/** Renders popper in body so Floating UI + map stacking/ancestors do not swallow pointer events. */
const DatePickerPopperPortal: FC<{ children?: ReactNode }> = ({ children }) =>
  typeof document !== 'undefined'
    ? createPortal(<>{children}</>, document.body)
    : null;

const TIMELINE_ID = 'dateTimelineSelector';
const POINTER_ID = 'datePointerSelector';

// Months of ruler kept after the selected day. A late-year date then shows
// the next January instead of stopping on 31 Dec with an empty track.
const TIMELINE_LOOKAHEAD_MONTHS = 3;

const endOfMonth = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth() + 1, 0);

const calculateStartAndEndDates = (startDate: Date, selectedTab: string) => {
  // Dates are stored at 12:00 UTC, which is already the next local day at
  // UTC+12 and beyond: read the year and month in UTC.
  let year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth();
  let startMonth = 0;

  if (selectedTab === Panel.AnticipatoryActionDrought) {
    // Use country-specific timeline offset for AA drought

    startMonth = getTimelineOffset();
    // Adjust year if we're before the timeline start month
    if (month < startMonth) {
      year -= 1;
    }
  }

  const start = new Date(year, startMonth, 1);
  const yearEnd = new Date(year, startMonth + 11, 31);

  if (selectedTab === Panel.AnticipatoryActionDrought) {
    return { start, end: yearEnd };
  }

  const lookaheadEnd = endOfMonth(
    new Date(startDate.getUTCFullYear(), month + TIMELINE_LOOKAHEAD_MONTHS, 1),
  );

  return { start, end: lookaheadEnd > yearEnd ? lookaheadEnd : yearEnd };
};

const DateSelector = memo(() => {
  const mapState = useMapState();
  const isGlobalMap = mapState?.isGlobalMap;
  const classes = useStyles();
  const {
    areLayerDatesLoading,
    selectedLayerDates: availableDates,
    selectedLayersWithDateSupport: selectedLayers,
    checkSelectedDateForLayerSupport,
  } = useLayers();

  const { startDate: stateStartDate } = mapState.dateRange;
  const tabValue = useSelector(leftPanelTabValueSelector);
  const [dateRange, setDateRange] = useState<DateRangeType[]>([
    {
      value: 0,
      label: '',
      month: '',
      isFirstDay: false,
      date: new Date().toISOString(),
    },
  ]);

  const [timelinePosition, setTimelinePosition] = useState<Point>({
    x: 0,
    y: 0,
  });

  const [pointerPosition, setPointerPosition] = useState<Point>({
    x: 0,
    y: 0,
  });
  const [isDatePickerOpen, setDatePickerOpen] = useState(false);
  const today = new Date();
  today.setUTCHours(12, 0, 0, 0); // Normalize today's date

  const timeLine = useRef<HTMLDivElement | null>(null);
  // Tracked in state so the width observer attaches whenever the bar mounts.
  // The selector renders null while dates load (e.g. AA flood data), so the
  // node can appear later without any other dependency changing.
  const [timeLineNode, setTimeLineNode] = useState<HTMLDivElement | null>(null);
  const setTimeLineRef = useCallback((node: HTMLDivElement | null) => {
    timeLine.current = node;
    setTimeLineNode(node);
  }, []);
  const [timeLineWidth, setTimeLineWidth] = useState(0);

  const { t } = useSafeTranslation();

  const locale = useDatePickerLocale();
  const { updateHistory } = useUrlHistory();
  const theme = useTheme();
  const smUp = useMediaQuery(theme.breakpoints.up('sm'));
  const xsDown = useMediaQuery(theme.breakpoints.down('xs'));

  const maxDate = useMemo(
    () =>
      utcTimestampToPickerDate(latestSelectableDate(availableDates).getTime()),
    [availableDates],
  );

  const AAConfig = useMemo(() => {
    const anticipatoryLayer = selectedLayers.find(layer =>
      isAnticipatoryActionLayer(layer.type),
    );
    if (anticipatoryLayer) {
      return getAAConfig(anticipatoryLayer.type as AnticipatoryAction);
    }
    return null;
  }, [selectedLayers]);

  const AAAvailableDates = useSelector((state: RootState) =>
    AAConfig ? AAConfig.availableDatesSelector(state) : null,
  );

  // Create a temporary layer for each AA window
  const AALayers: DateCompatibleLayerWithDateItems[] = useMemo(() => {
    if (!AAAvailableDates) {
      return [];
    }

    if (isWindowedDates(AAAvailableDates)) {
      return [
        {
          id: 'anticipatory_action_window_1',
          title: 'Window 1',
          dateItems: AAAvailableDates['Window 1'],
          type: AnticipatoryAction.drought,
          opacity: 1,
        },
        {
          id: 'anticipatory_action_window_2',
          title: 'Window 2',
          dateItems: AAAvailableDates['Window 2'],
          type: AnticipatoryAction.drought,
          opacity: 1,
        },
      ];
    }

    return [
      {
        id: 'anticipatory_action_storm',
        title: 'Anticipatory Action Storm',
        dateItems: AAAvailableDates,
        type: AnticipatoryAction.storm,
        opacity: 1,
      },
      {
        id: 'anticipatory_action_flood',
        title: 'Anticipatory Action Flood',
        dateItems: AAAvailableDates,
        type: AnticipatoryAction.flood,
        opacity: 1,
      },
    ];
  }, [AAAvailableDates]);

  // Replace anticipatory action unique layer by window1 and window2 layers
  // Keep anticipatory actions at the top of the timeline
  const orderedLayers: DateCompatibleLayerWithDateItems[] = useMemo(
    () =>
      selectedLayers
        .sort((a, b) => {
          const aIsAnticipatory = a.id.includes('anticipatory_action_drought');
          const bIsAnticipatory = b.id.includes('anticipatory_action_drought');
          if (aIsAnticipatory && !bIsAnticipatory) {
            return -1;
          }
          if (!aIsAnticipatory && bIsAnticipatory) {
            return 1;
          }
          return 0;
        })
        .map(layer => {
          if (isAnticipatoryActionLayer(layer.type)) {
            return AALayers.filter(al => al.type === layer.type);
          }
          return layer;
        })
        .flat(),
    [selectedLayers, AALayers],
  );

  const timelineStartDate: string = useMemo(
    () => new Date(dateRange[0].value).toDateString(),
    [dateRange],
  );

  const dateSelector = mapState.dateRange;

  // We truncate layer by removing date that will not be drawn to the Timeline
  const truncatedLayers: DateItem[][] = useMemo(() => {
    // returns the index of the first date in layer that matches the first Timeline date
    const findLayerFirstDateIndex = (items: DateItem[]): number =>
      items
        .map(d => new Date(d.displayDate).toDateString())
        .indexOf(timelineStartDate);

    return [
      ...orderedLayers.map(layer => {
        const firstIndex = findLayerFirstDateIndex(layer.dateItems);
        if (firstIndex === -1) {
          return layer.dateItems;
        }
        // Truncate the date item array at index matching timeline first date with a buffer of 1 day.
        // Use Math.max to prevent negative indices - when firstIndex is 0, slice(-1) would
        // incorrectly return only the last element instead of the full array.
        return layer.dateItems.slice(Math.max(firstIndex - 1, 0));
      }),
    ];
  }, [orderedLayers, timelineStartDate]);

  const visibleLayers = useMemo(
    () =>
      truncatedLayers.map((layer, index) => {
        const layerQueryDate = getRequestDate(
          layer,
          dateSelector.startDate as SelectedDateTimestamp,
          // Do not default to most recent for anticpatory action layers.
          // TODO - what about other layers?
          !orderedLayers[index].id.includes('anticipatory_action'),
        );
        // Filter date items based on queryDate and layerQueryDate
        return layer.filter(
          item =>
            (layerQueryDate &&
              datesAreEqualWithoutTime(item.queryDate, layerQueryDate)) ||
            datesAreEqualWithoutTime(item.queryDate, item.displayDate),
        );
      }),
    [orderedLayers, truncatedLayers, dateSelector.startDate],
  );

  useLayoutEffect(() => {
    const node = timeLineNode;
    if (!node) {
      setTimeLineWidth(0);
      return undefined;
    }
    const update = () => setTimeLineWidth(node.offsetWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [timeLineNode]);

  useLayoutEffect(() => {
    // Width is 0 before the bar is laid out. Shifting then parks the cursor
    // on the left and leaves the rest of the track blank.
    if (timeLineWidth <= 0 || dateRange.length <= 1) {
      return;
    }

    const timelineWidth = dateRange.length * TIMELINE_ITEM_WIDTH;
    const endPinnedOffset = timeLineWidth - timelineWidth;
    const pointerInTail = pointerPosition.x >= timelineWidth - timeLineWidth;
    const visibleStart = -timelinePosition.x;
    const pointerVisible =
      pointerPosition.x >= visibleStart &&
      pointerPosition.x <= visibleStart + timeLineWidth;

    // A date near the end stays pinned to the right edge, even when the
    // cursor is already on screen. Otherwise a late-year month sits on the left.
    if (!pointerInTail && pointerVisible) {
      return;
    }

    const timelineXOffset = pointerInTail
      ? endPinnedOffset
      : Math.max(
          endPinnedOffset,
          Math.min(0, -pointerPosition.x + timeLineWidth / 2),
        );

    setTimelinePosition(current =>
      current.x === timelineXOffset ? current : { x: timelineXOffset, y: 0 },
    );
    // timelinePosition is read only to skip a shift when the cursor is already
    // visible. Dragging the ruler updates it and must not re-run this effect.
  }, [pointerPosition.x, dateRange.length, timeLineWidth]);

  const panelTab = useSelector(leftPanelTabValueSelector);

  const effectiveSelectedDate = useMemo(
    () => getDefaultCompatibleDate(availableDates, stateStartDate),
    [availableDates, stateStartDate],
  );

  const range = useMemo(() => {
    const startDate = effectiveSelectedDate
      ? new Date(effectiveSelectedDate)
      : new Date();
    const { start, end } = calculateStartAndEndDates(startDate, panelTab);

    // Normalize end date to 12:00 UTC to ensure December 31st is included
    // This fixes timezone issues where end date at 00:00 local time becomes previous day in UTC
    const normalizedEnd = new Date(
      Date.UTC(end.getFullYear(), end.getMonth(), end.getDate(), 12, 0, 0),
    );
    const normalizedStart = new Date(
      Date.UTC(
        start.getFullYear(),
        start.getMonth(),
        start.getDate(),
        12,
        0,
        0,
      ),
    );

    const daysArray: Date[] = [];

    for (
      let currentDate = normalizedStart;
      currentDate <= normalizedEnd;
      currentDate = new Date(currentDate.getTime() + 1 * oneDayInMs)
    ) {
      daysArray.push(new Date(currentDate));
    }

    return daysArray.map(date => {
      date.setUTCHours(12, 0, 0, 0);
      // 12:00 UTC is already the next local day at UTC+12 and beyond, so
      // format a local date that has the same year, month and day as in UTC.
      const utcDay = new Date(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate(),
      );
      return {
        value: date.getTime(),
        label: dateStrToUpperCase(
          format(date, 'PP', {
            locale: locales[locale],
          }),
        ),
        month: dateStrToUpperCase(
          format(date, DateFormat.ShortMonthYear, {
            locale: locales[locale],
          format(utcDay, DateFormat.MonthFirst, {
            locale: locales[locale as keyof typeof locales],
          }),
        ),
        month: dateStrToUpperCase(
          format(utcDay, DateFormat.ShortMonthYear, {
            locale: locales[locale as keyof typeof locales],
          }),
        ),
        date: getFormattedDate(date, 'default') as string,
        isFirstDay: date.getUTCDate() === 1,
      };
    });
  }, [effectiveSelectedDate, locale, panelTab]);

  const dateIndex = useMemo(
    () =>
      findIndex(
        range,
        date =>
          !!effectiveSelectedDate &&
          datesAreEqualWithoutTime(date.value, effectiveSelectedDate),
      ),
    [effectiveSelectedDate, range],
  );

  // Create timeline range and set pointer position
  // Recalculate when availableDates changes to ensure timeline updates when dates are loaded
  useEffect(() => {
    setDateRange(range);
    setPointerPosition({
      x: dateIndex * TIMELINE_ITEM_WIDTH,
      y: 0,
    });
  }, [dateIndex, range, availableDates]);

  // Keys are UTC midnights. Picker cells are local midnights, so filterDate
  // keys them by the cell's local year, month, and day rather than by epoch.
  const includedDatesSet = useMemo(
    () =>
      new Set([
        ...(availableDates?.map(d => dateWithoutTime(d)) ?? []),
        // Allow picking "today" (UTC-noon normalized above) so unsupported dates surface a clear error
        dateWithoutTime(today),
      ]),
    [availableDates],
  );

  // Find the dates that are queriable
  const selectableDates = useMemo(() => {
    if (truncatedLayers.length === 0) {
      return [];
    }
    // Get the dates that are queriable for any layers
    const dates = truncatedLayers.map(layerDates =>
      layerDates.map(dateItem => dateItem.displayDate),
    );

    // All dates in AA windows should be selectable, regardless of overlap
    if (isAnticipatoryActionLayer(panelTab) && AAAvailableDates) {
      if (isWindowedDates(AAAvailableDates)) {
        dates.push(
          AAAvailableDates?.['Window 1']?.map(d => d.displayDate) ?? [],
          AAAvailableDates?.['Window 2']?.map(d => d.displayDate) ?? [],
        );
      } else {
        dates.push(AAAvailableDates?.map(d => d.displayDate) ?? []);
      }

      return dates
        .reduce((acc, currentArray) => {
          const accSet = new Set(acc.map(dateWithoutTime));
          return [
            ...acc,
            ...currentArray.filter(date => !accSet.has(dateWithoutTime(date))),
          ];
        })
        .sort((a, b) => a - b);
    }

    // Other layers should rely on the dates available in truncatedLayers
    return dates.reduce((acc, currentArray) => {
      const currentSet = new Set(currentArray.map(dateWithoutTime));
      return acc.filter(date => currentSet.has(dateWithoutTime(date)));
    });
  }, [AAAvailableDates, panelTab, truncatedLayers]);

  const updateStartDate = useCallback(
    (date: Date, isUpdatingHistory: boolean) => {
      if (!isUpdatingHistory) {
        return;
      }
      const time = date.getTime();
      const selectedIndex = findDateIndex(availableDates, date.getTime());
      checkSelectedDateForLayerSupport(date.getTime());
      if (
        selectedIndex < 0 ||
        (stateStartDate &&
          datesAreEqualWithoutTime(
            availableDates[selectedIndex],
            stateStartDate,
          ))
      ) {
        return;
      }
      if (isGlobalMap) {
        updateHistory('date', getFormattedDate(time, 'default') as string);
      }
      mapState.actions.updateDateRange({ startDate: time });
    },
    [
      availableDates,
      checkSelectedDateForLayerSupport,
      stateStartDate,
      isGlobalMap,
      updateHistory,
      mapState.actions,
    ],
  );

  useEffect(() => {
    if (stateStartDate === undefined && effectiveSelectedDate !== undefined) {
      updateStartDate(new Date(effectiveSelectedDate), true);
    }
  }, [effectiveSelectedDate, stateStartDate, updateStartDate]);

  const setDatePosition = useCallback(
    (
      date: number | undefined,
      increment: number,
      isUpdatingHistory: boolean,
    ) => {
      if (date === undefined) {
        return;
      }
      const selectedIndex = findDateIndex(availableDates, date);

      if (availableDates[selectedIndex + increment]) {
        updateStartDate(
          new Date(availableDates[selectedIndex + increment]),
          isUpdatingHistory,
        );
      }
    },
    [availableDates, updateStartDate],
  );

  // move pointer to closest date when change map layer
  useEffect(() => {
    setDatePosition(effectiveSelectedDate, 0, false);
  }, [effectiveSelectedDate, setDatePosition]);

  // scroll right with the `>` button
  const incrementDate = useCallback(() => {
    if (stateStartDate === undefined) {
      return;
    }
    // find the next observation date to jump to
    // if multiple layers are active, we pick the first observation date
    // for any layer
    // Use orderedLayers to access all dates, not just those in the current timeline
    const nextObservationDateItem: DisplayDateTimestamp | undefined =
      findMatchingDateBetweenLayers(
        orderedLayers.map(l =>
          l.dateItems.filter(
            (d: DateItem) =>
              d.queryDate > stateStartDate &&
              (d.queryDate as number) === (d.displayDate as number),
          ),
        ),
        'forward',
      );
    if (nextObservationDateItem !== undefined) {
      setDatePosition(nextObservationDateItem, 0, true);
    }
  }, [setDatePosition, stateStartDate, orderedLayers]);

  // scroll left with the `<` button
  const decrementDate = useCallback(() => {
    if (stateStartDate === undefined) {
      return;
    }
    // find the previous observation date to jump to
    // if multiple layers are active, pick the first date for any layer
    // Skip the current validity period by excluding dates with the same queryDate
    // Use orderedLayers to access all dates, not just those in the current timeline
    const previousObservationDateItem: DisplayDateTimestamp | undefined =
      findMatchingDateBetweenLayers(
        orderedLayers.map(l => {
          // Get the current queryDate for this layer
          const currentQueryDate = getRequestDate(
            l.dateItems,
            stateStartDate as SelectedDateTimestamp,
            !l.id.includes('anticipatory_action'),
          );
          // Filter to observation dates before current date, excluding current validity period

          return l.dateItems.filter(
            (d: DateItem) =>
              d.queryDate < stateStartDate &&
              (d.queryDate as number) === (d.displayDate as number) &&
              (currentQueryDate === undefined ||
                !datesAreEqualWithoutTime(d.queryDate, currentQueryDate)),
          );
        }),
        'back',
      );
    if (previousObservationDateItem !== undefined) {
      setDatePosition(previousObservationDateItem, 0, true);
    }
  }, [setDatePosition, stateStartDate, orderedLayers]);

  const clickDate = useCallback(
    (index: number) => {
      const selectedIndex = findDateIndex(
        selectableDates,
        dateRange[index].value,
      );
      const inRangeDate = new Date(dateRange[index].value);

      updateStartDate(inRangeDate, true);

      if (
        selectedIndex < 0 ||
        (stateStartDate &&
          datesAreEqualWithoutTime(
            selectableDates[selectedIndex],
            stateStartDate,
          ))
      ) {
        return;
      }
      setPointerPosition({ x: index * TIMELINE_ITEM_WIDTH, y: 0 });
      const updatedDate = new Date(selectableDates[selectedIndex]);
      updateStartDate(updatedDate, true);
    },
    [
      selectableDates,
      dateRange,
      stateStartDate,
      setPointerPosition,
      updateStartDate,
    ],
  );

  // Set timeline position after being dragged
  const onTimelineStop = useCallback((_e: DraggableEvent, position: Point) => {
    setTimelinePosition(position);
  }, []);

  const onPointerStart = useCallback((e: DraggableEvent) => {
    e.stopPropagation();
  }, []);

  const onPointerDrag = useCallback(
    (_e: DraggableEvent, position: Point) => {
      const exactX = Math.round(position.x / TIMELINE_ITEM_WIDTH);
      if (exactX >= dateRange.length) {
        return;
      }
      const selectedIndex = findDateIndex(
        availableDates,
        dateRange[exactX].value,
      );
      if (selectedIndex < 0) {
        return;
      }
      setPointerPosition({
        x: exactX * TIMELINE_ITEM_WIDTH,
        y: position.y,
      });

      // Hide all tooltips
      const allTooltips = document.querySelectorAll('[data-date-index]');
      allTooltips.forEach(tooltip => {
        tooltip.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      });

      // Show current tooltip
      const tooltipElement = document.querySelector(
        `[data-date-index="${exactX}"]`,
      );
      if (tooltipElement) {
        tooltipElement.dispatchEvent(
          new MouseEvent('mouseover', { bubbles: true }),
        );
      }
    },
    [availableDates, dateRange],
  );

  // Set pointer position after being dragged
  const onPointerStop = useCallback(
    (_e: DraggableEvent, position: Point) => {
      const exactX = Math.round(position.x / TIMELINE_ITEM_WIDTH);
      if (exactX >= dateRange.length) {
        return;
      }
      clickDate(exactX);
      // Hide the tooltip for exactX
      const tooltipElement = document.querySelector(
        `[data-date-index="${exactX}"]`,
      );
      if (tooltipElement) {
        tooltipElement.dispatchEvent(
          new MouseEvent('mouseout', { bubbles: true }),
        );
      }
    },
    [clickDate, dateRange],
  );

  const handleOnDatePickerChange = useCallback(
    (date: Date) => {
      updateStartDate(date, true);
    },
    [updateStartDate],
  );

  const closeDatePicker = useCallback(() => setDatePickerOpen(false), []);

  const handleDatePickerChangeAndClose = useCallback(
    (date: Date | null) => {
      if (date) {
        // The cell's local day is the UTC day. Store 12:00 UTC, not local midnight.
        handleOnDatePickerChange(pickerDateToUtcNoon(date));
      }
      setDatePickerOpen(false);
    },
    [handleOnDatePickerChange],
  );

  const handleDatePickerInputClick = useCallback(() => {
    setDatePickerOpen(prev => !prev);
  }, []);

  // Stable element reference — inline `<DateSelectorInput />` on every render makes
  // react-datepicker re-clone the input and re-run MUI ref composition (setRef),
  // which can hit React 19's max update depth during rapid layer/date churn.
  const datePickerCustomInput = useMemo(() => <DateSelectorInput />, []);

  // Stable `selected` instance when the calendar day is unchanged so rapid layer /
  // date churn does not force extra DatePicker internal updates.
  const selectedPickerDate = useMemo(() => {
    if (!effectiveSelectedDate) {
      return new Date();
    }
    return utcTimestampToPickerDate(effectiveSelectedDate);
  }, [effectiveSelectedDate]);

  // Don't display the date selector if:
  // - Dates are still loading for the selected layers
  // - The dateRange hasn't been computed yet
  // - Available dates failed to load (selectedLayers has items but availableDates is empty)
  if (
    areLayerDatesLoading ||
    dateRange.length <= 1 ||
    (selectedLayers.length > 0 && availableDates.length === 0)
  ) {
    return null;
  }

  return (
    <div
      className={classes.container}
      style={{ zIndex: tabValue === Panel.Charts ? -1 : 1300 }}
    >
      <Grid
        container
        alignItems="center"
        justifyContent="center"
        className={
          isGlobalMap
            ? classes.datePickerContainer
            : classes.datePickerContainerDashboard
        }
      >
        {/* Mobile */}
        <Grid item xs={12} sm={1} className={classes.datePickerGrid}>
          {!smUp && (
            <Button onClick={decrementDate}>
              <ChevronLeft style={{ color: '#101010' }} />
            </Button>
          )}

          <DatePicker
            locale={locale}
            dateFormat="PP"
            className={classes.datePickerInput}
            selected={selectedPickerDate}
            open={isDatePickerOpen}
            onInputClick={handleDatePickerInputClick}
            onClickOutside={closeDatePicker}
            onCalendarClose={closeDatePicker}
            preventOpenOnFocus
            popperContainer={DatePickerPopperPortal}
            popperPlacement="top-start"
            popperClassName={classes.datePickerCalendarPopper}
            onChange={handleDatePickerChangeAndClose}
            maxDate={maxDate}
            peekNextMonth
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            customInput={datePickerCustomInput}
            // Include "today" so that the user can select it and get an error message if
            // the selected date is not available
            filterDate={(date: Date) =>
              includedDatesSet.has(pickerDayKey(date))
            }
          >
            {/* Built-in Today selects the local day. The calendar shows UTC days. */}
            <button
              type="button"
              className="react-datepicker__today-button"
              onClick={() =>
                handleDatePickerChangeAndClose(
                  utcTimestampToPickerDate(today.getTime()),
                )
              }
            >
              {t('Today')}
            </button>
          </DatePicker>

          {!smUp && (
            <Button onClick={incrementDate}>
              <ChevronRight style={{ color: '#101010' }} />
            </Button>
          )}
        </Grid>

        {/* Desktop */}
        <Grid item xs={12} sm className={classes.slider}>
          {!xsDown && (
            <Button
              id="chevronLeftButton"
              onClick={decrementDate}
              className={classes.chevronDate}
            >
              <ChevronLeft />
            </Button>
          )}
          <Grid className={classes.dateContainer} ref={setTimeLineRef}>
            <Draggable
              axis="x"
              handle={`#${TIMELINE_ID}`}
              bounds={{
                top: 0,
                bottom: 0,
                right: 0,
                left:
                  get(timeLine.current, 'offsetWidth', 0) -
                  dateRange.length * TIMELINE_ITEM_WIDTH,
              }}
              position={timelinePosition}
              onStop={onTimelineStop}
              enableUserSelectHack={false}
            >
              <div className={classes.timeline} id={TIMELINE_ID}>
                <Grid
                  container
                  alignItems="stretch"
                  className={classes.dateLabelContainer}
                  style={{
                    minWidth: `${dateRange.length * TIMELINE_ITEM_WIDTH}px`,
                  }}
                >
                  <TimelineItems
                    dateRange={dateRange}
                    clickDate={clickDate}
                    locale={locale}
                    orderedLayers={orderedLayers}
                    truncatedLayers={visibleLayers}
                    availableDates={availableDates}
                    showDraggingCursor={
                      get(timeLine.current, 'offsetWidth', 0) -
                        dateRange.length * TIMELINE_ITEM_WIDTH <
                      0
                    }
                    selectedDate={stateStartDate ?? 0}
                  />
                </Grid>
                {stateStartDate && (
                  <Draggable
                    axis="x"
                    handle={`#${POINTER_ID}`}
                    bounds={{
                      top: 0,
                      bottom: 0,
                      left: 0,
                      right: dateRange.length * TIMELINE_ITEM_WIDTH,
                    }}
                    grid={[TIMELINE_ITEM_WIDTH, 1]}
                    position={pointerPosition}
                    onStart={onPointerStart}
                    onStop={onPointerStop}
                    onDrag={onPointerDrag}
                    enableUserSelectHack={false}
                  >
                    <div className={classes.pointer} id={POINTER_ID}>
                      <img
                        src={TickSvg}
                        alt="Tick Svg"
                        style={{ pointerEvents: 'none', marginTop: -29 }}
                      />
                    </div>
                  </Draggable>
                )}
              </div>
            </Draggable>
          </Grid>
          {!xsDown && (
            <Button
              id="chevronRightButton"
              onClick={incrementDate}
              className={classes.chevronDate}
            >
              <ChevronRight />
            </Button>
          )}
        </Grid>
      </Grid>
    </div>
  );
});

const useStyles = makeStyles((theme: Theme) =>
  createStyles({
    container: {
      position: 'absolute',
      bottom: '1.5rem',
      width: '100%',
    },

    chevronDate: {
      // Use && to increase specificity — bypassing MUI dev environment issue
      '&&': {
        padding: 0,
        minWidth: '24px',
        marginBottom: 'auto',
        marginTop: 'auto',
        marginRight: '10px',
        marginLeft: '10px',
        color: '#101010',
      },
      '&:hover': {
        backgroundColor: 'rgba(211,211,211, 0.3)',
      },
    },

    datePickerContainer: {
      border: '1px solid #D4D4D4',
      boxShadow: '0px 4px 4px rgba(0, 0, 0, 0.25)',
      backgroundColor: 'white',
      color: '#101010',
      borderRadius: '8px',
      width: '90%',
      margin: 'auto',
      textAlign: 'center',
    },
    datePickerContainerDashboard: {
      border: '1px solid #D4D4D4',
      boxShadow: 'none',
      backgroundColor: 'white',
      color: '#101010',
      borderRadius: '8px',
      width: 'calc(100% - 16px)',
      textAlign: 'center',
    },

    datePickerInput: {
      backgroundColor: 'white',
      color: '#101010',
      paddingBottom: theme.spacing(2),
      paddingTop: theme.spacing(2),
    },

    datePickerCalendarPopper: {
      zIndex: theme.zIndex.modal,
    },

    datePickerGrid: {
      display: 'flex',
      minWidth: 150,
      justifyContent: 'center',
      [theme.breakpoints.down('xs')]: {
        marginBottom: theme.spacing(1),
      },
    },

    slider: {
      display: 'flex',
    },

    dateContainer: {
      position: 'relative',
      height: 54,
      flexGrow: 1,
      overflow: 'hidden',
    },

    dateLabelContainer: {
      position: 'absolute',
      flexWrap: 'nowrap',
    },

    timeline: {
      position: 'absolute',
      top: 8,
      touchAction: 'pan-x',
      WebkitTouchCallout: 'none',
      WebkitUserSelect: 'none',
      userSelect: 'none',
    },

    pointer: {
      position: 'absolute',
      zIndex: 5,
      marginTop: 22,
      left: -11,
      height: '16px',
      cursor: 'grab',
    },
  }),
);

export default DateSelector;
