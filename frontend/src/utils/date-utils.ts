import { format as formatDateFns, type Locale, type Month } from 'date-fns';

import {
  ChartLatestPeriod,
  CoverageEndDateTimestamp,
  CoverageStartDateTimestamp,
  DateItem,
  DisplayDateTimestamp,
  QueryDateTimestamp,
  SeasonBounds,
  SeasonBoundsConfig,
} from '../config/types';
import { DateFormat } from './name-utils';

// App code registers the shared date locale (utils/dateLocale). Scripts that
// import this module under plain ts-node leave it unset and keep the runtime
// default locale, without loading i18n.
let resolveDefaultDateLocale: () => string | undefined = () => undefined;

export const setDefaultDateLocaleResolver = (fn: () => string): void => {
  resolveDefaultDateLocale = fn;
};

const localeNumericUtcFormatters = new Map<string, Intl.DateTimeFormat>();

function localeNumericUtcFormatter(
  locale: string | undefined,
): Intl.DateTimeFormat {
  const key = locale ?? '';
  const cached = localeNumericUtcFormatters.get(key);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  });
  localeNumericUtcFormatters.set(key, formatter);
  return formatter;
}

// Some browsers' Intl lacks locales the app supports (Chrome has no `km` or
// `mn`) and would show those dates in English. App code registers a lookup
// for such locales' date-fns data (utils/dateLocale), and dates in them are
// formatted with date-fns instead. Unset in scripts.
let dateFnsOnlyLocale: (locale: string) => Locale | undefined = () => undefined;

export const setDateFnsOnlyLocaleResolver = (
  fn: (locale: string) => Locale | undefined,
): void => {
  dateFnsOnlyLocale = fn;
};

/** Format a UTC calendar day with date-fns, for locales only it supports. */
function formatUtcDayWithDateFns(
  date: number | string | Date,
  pattern: string,
  locale: string | undefined,
): string | undefined {
  const fnsLocale = locale ? dateFnsOnlyLocale(locale) : undefined;
  if (!fnsLocale) {
    return undefined;
  }
  const d = new Date(date);
  return formatDateFns(
    new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
    pattern,
    { locale: fnsLocale },
  );
}

/**
 * date-fns short numeric date pattern with two-digit day and month and a
 * four-digit year, e.g. mn `y.MM.dd` -> `yyyy.MM.dd`, km `dd/MM/yyyy`.
 */
export function numericDateFnsPattern(fnsLocale: Locale): string {
  return fnsLocale
    .formatLong!.date({ width: 'short' })
    .replace(/y+/g, 'yyyy')
    .replace(/M+/g, 'MM')
    .replace(/d+/g, 'dd');
}

/**
 * Short month name for hyphenated dates. Drops the abbreviation dot some
 * locales add (fr `nov.`, ru `нояб.`) so dates read `07-nov-1992`, not
 * `07-nov.-1992`.
 */
export function shortMonthName(
  date: Date,
  locale: string | undefined,
  timeZone?: string,
): string {
  const fnsLocale = locale ? dateFnsOnlyLocale(locale) : undefined;
  const name = fnsLocale
    ? fnsLocale.localize.month(
        (timeZone === 'UTC' ? date.getUTCMonth() : date.getMonth()) as Month,
        { width: 'abbreviated' },
      )
    : date.toLocaleString(locale, { month: 'short', timeZone });
  return name.replace(/\.$/, '');
}

const shortMonthNameUTC = (date: Date, locale: string | undefined) =>
  shortMonthName(date, locale, 'UTC');

/**
 * Keep a hyphenated date left-to-right inside RTL text. Arabic month names
 * otherwise reorder `21-نوفمبر-2026`. Marks are invisible in LTR UI.
 */
export function isolateLtr(text: string): string {
  return `\u2066${text}\u2069`;
}

export interface StartEndDate {
  startDate?: number;
  endDate?: number;
}

const millisecondsInADay = 24 * 60 * 60 * 1000;

export const getCurrentDateTimeForUrl = (): string =>
  new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');

export const dateWithoutTime = (date: number | Date): number => {
  const cleanDate = date instanceof Date ? date.getTime() : date;
  return cleanDate - (cleanDate % millisecondsInADay);
};

export const datesAreEqualWithoutTime = (
  date1: number | Date,
  date2: number | Date,
): boolean => {
  const cleanDate1 = date1 instanceof Date ? date1.getTime() : date1;
  const cleanDate2 = date2 instanceof Date ? date2.getTime() : date2;
  return (
    cleanDate1 - (cleanDate1 % millisecondsInADay) ===
    cleanDate2 - (cleanDate2 % millisecondsInADay)
  );
};

/**
 * Local midnight whose year, month, and day match the UTC calendar day.
 * The date picker displays and compares local dates, while layer dates are
 * stored at 12:00 UTC. At UTC+12 and beyond, that instant is already the next
 * local day, so the picker must be given this local date instead.
 */
export const utcTimestampToPickerDate = (time: number): Date => {
  const utcDate = new Date(time);
  return new Date(
    utcDate.getUTCFullYear(),
    utcDate.getUTCMonth(),
    utcDate.getUTCDate(),
  );
};

/**
 * 12:00 UTC on the calendar day shown by a date-picker cell.
 * react-datepicker passes local midnight, which at UTC+12 and beyond is still
 * the previous UTC day.
 */
export const pickerDateToUtcNoon = (date: Date): Date =>
  new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0),
  );

/** IANA time zone of the browser, e.g. "Pacific/Auckland". */
export const getRequesterTimeZone = (): string | undefined =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * UTC midnight of the calendar day that `date` falls on in `timeZone`.
 * Uses the local time zone when `timeZone` is missing or invalid.
 */
export const dayKeyInTimeZone = (date: Date, timeZone?: string | null) => {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      }).formatToParts(date);
      const part = (type: string) =>
        Number(parts.find(p => p.type === type)?.value);
      return Date.UTC(part('year'), part('month') - 1, part('day'));
    } catch {
      // Invalid time zone: fall back to the local day.
    }
  }
  return pickerDayKey(date);
};

/** UTC-midnight key for the calendar day shown by a date-picker cell. */
export const pickerDayKey = (date: Date): number =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * filterDate for a picker limited to `pickerDates`. includeDates scans every
 * date for each calendar cell, which is slow for long daily series; a Set of
 * day keys is one lookup per cell.
 */
export const pickerDayFilter = (
  pickerDates: ReadonlyArray<Date>,
): ((date: Date) => boolean) => {
  const dayKeys = new Set(pickerDates.map(pickerDayKey));
  return (date: Date) => dayKeys.has(pickerDayKey(date));
};

/** Earliest of `pickerDates`, or undefined if there are none. */
export const earliestPickerDate = (
  pickerDates: ReadonlyArray<Date>,
): Date | undefined =>
  pickerDates.reduce<Date | undefined>(
    (earliest, date) =>
      earliest && earliest.getTime() <= date.getTime() ? earliest : date,
    undefined,
  );

/**
 * Picker date for the Today button of a picker limited to `pickerDates`:
 * the latest of them on or before today's UTC day, or null if there is none.
 */
export const todayOrLatestPickerDate = (
  pickerDates: ReadonlyArray<Date>,
  now: number = Date.now(),
): Date | null => {
  const todayKey = pickerDayKey(utcTimestampToPickerDate(now));
  return pickerDates.reduce<Date | null>((latest, date) => {
    const key = pickerDayKey(date);
    if (key > todayKey || (latest && key <= pickerDayKey(latest))) {
      return latest;
    }
    return date;
  }, null);
};

/**
 * Latest date a calendar may select.
 * Today when the list is empty or every date is in the past.
 * The latest available date when that date is still ahead (forecasts).
 */
export const latestSelectableDate = (
  dates: ReadonlyArray<Date | number>,
  now: number = Date.now(),
): Date => {
  let max = now;
  for (const date of dates) {
    const time = date instanceof Date ? date.getTime() : date;
    if (time > max) {
      max = time;
    }
  }
  return new Date(max);
};

function diffInDays(date1: Date, date2: Date) {
  // Normalize both dates to midnight UTC
  const d1 = new Date(
    Date.UTC(date1.getUTCFullYear(), date1.getUTCMonth(), date1.getUTCDate()),
  );
  const d2 = new Date(
    Date.UTC(date2.getUTCFullYear(), date2.getUTCMonth(), date2.getUTCDate()),
  );

  const date1InMs = d1.getTime();
  const date2InMs = d2.getTime();

  const differenceInMs = Math.abs(date1InMs - date2InMs);

  const diff = Math.floor(differenceInMs / millisecondsInADay);

  return diff;
}

/**
 * Returns an array of timestamps (one per day) between startDate and endDate.
 */
export const generateDatesRange = (startDate: Date, endDate: Date): number[] =>
  Array.from({ length: diffInDays(startDate, endDate) + 1 }, (_, index) => {
    const clone = new Date(startDate.getTime());
    clone.setUTCDate(startDate.getUTCDate() + index);
    return clone.getTime();
  });

export const generateDateItemsRange = (
  startEndDateList: StartEndDate[],
): DateItem[] => {
  if (startEndDateList.length === 0) {
    return [];
  }

  return startEndDateList.flatMap(range => {
    const datesInTime: number[] = generateDatesRange(
      new Date(range.startDate || 0),
      new Date(range.endDate || 0),
    );

    const dateItems: DateItem[] = datesInTime.map(dateInTime => ({
      displayDate: dateInTime as DisplayDateTimestamp,
      queryDate: range.startDate! as QueryDateTimestamp,
      startDate: range.startDate! as CoverageStartDateTimestamp,
      endDate: range.endDate! as CoverageEndDateTimestamp,
    }));

    return dateItems;
  });
};

// search array of timestamps for a given timestamp, using
// the binary search algorithm.
// The array MUST be sorted in ascending order.
// Use callback to extract timestamp values from array items.
export function binaryFind<T extends any>(
  arr: T[],
  ts: number,
  cb: (x: T) => number,
): number {
  let left = 0;
  let right = arr.length - 1;
  while (left <= right) {
    const testIdx = Math.floor((left + right) / 2);
    const val = cb(arr[testIdx]);
    if (val < ts) {
      left = testIdx + 1;
    } else if (val > ts) {
      right = testIdx - 1;
    } else {
      return testIdx;
    }
  }
  return -1;
}

// check if an array includes the given value using
// the binary search algorithm.
// The array MUST be sorted in ascending order.
// Use callback to extract timestamp values from array items.
export function binaryIncludes<T extends any>(
  arry: T[],
  timestamp: number,
  callback: (x: T) => number,
): boolean {
  return binaryFind(arry, timestamp, callback) > -1;
}

export const dateStrToUpperCase = (dateStr: string): string =>
  `${dateStr.slice(0, 1).toUpperCase()}${dateStr.slice(1)}`;

export const getFormattedDate = (
  date: number | string | undefined | Date,
  format:
    | 'default'
    | 'snake'
    | 'locale'
    | 'localeUTC'
    | 'monthDay'
    | 'localeShortUTC'
    | 'monthYearUTC'
    | 'quarterYearUTC'
    | 'localeNumericUTC'
    | 'dayMonthNameUTC'
    | 'short'
    | 'shortDayFirst'
    | DateFormat.DefaultSnakeCase
    | DateFormat.Default
    | DateFormat.DateTime
    | DateFormat.DayFirstSnakeCase
    | DateFormat.DayFirstHyphen
    | DateFormat.ISO
    | DateFormat.MiddleEndian
    | DateFormat.TimeOnly
    | DateFormat.DayFirstHyphenMonthName
    | DateFormat.LocaleNumeric,
  dateLocale: string = 'default',
) => {
  if (date === undefined) {
    return undefined;
  }

  // 'default' means the app's shared date locale (language + browser region),
  // not the browser locale. See utils/dateLocale.
  // Resolved lazily: only locale-aware formats need it, and ISO formatting
  // runs in hot loops. Unset in scripts → runtime default locale.
  const getLocale = () =>
    dateLocale === 'default' ? resolveDefaultDateLocale() : dateLocale;

  const jsDate = new Date(date);
  const year = jsDate.getUTCFullYear();
  const month = String(jsDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(jsDate.getUTCDate()).padStart(2, '0');

  // Example for June 30th, 1999
  switch (format) {
    // Example: "1999-06-30"
    case 'default':
    case DateFormat.Default:
      return `${year}-${month}-${day}`;

    // Example: "1999_06_30"
    case 'snake':
    case DateFormat.DefaultSnakeCase:
      return `${year}_${month}_${day}`;

    // Example: "06/30"
    case 'short':
      return `${month}/${day}`;

    // Example: "30-06"
    case 'shortDayFirst':
      return `${day}-${month}`;

    // Example: "30_06_1999"
    case DateFormat.DayFirstSnakeCase:
      return `${day}_${month}_${year}`;

    // Example: "30-06-1999"
    case DateFormat.DayFirstHyphen:
      return `${day}-${month}-${year}`;

    // Example: "30-Jun-1999" (month name follows dateLocale)
    // Example: "30-Jun" (month name follows dateLocale)
    case 'dayMonthNameUTC': {
      return isolateLtr(`${day}-${shortMonthNameUTC(jsDate, getLocale())}`);
    }

    case DateFormat.DayFirstHyphenMonthName: {
      return isolateLtr(
        `${day}-${shortMonthNameUTC(jsDate, getLocale())}-${year}`,
      );
    }

    // Example: "06/30/1999"
    case DateFormat.MiddleEndian:
      return `${month}/${day}/${year}`;

    case DateFormat.TimeOnly:
    case DateFormat.DateTime:
    case DateFormat.ISO: {
      const hours = String(jsDate.getUTCHours()).padStart(2, '0');
      const minutes = String(jsDate.getUTCMinutes()).padStart(2, '0');
      switch (format) {
        // Example: "00:00"
        case DateFormat.TimeOnly:
          return `${hours}:${minutes}`;
        // Example: "1999-06-30 00:00"
        case DateFormat.DateTime:
          return `${year}-${month}-${day} ${hours}:${minutes}`;
        // Example: "1999-06-30T00:00:00"
        case DateFormat.ISO: {
          const seconds = String(jsDate.getUTCSeconds()).padStart(2, '0');
          return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
        }
        default:
          throw new Error(`Invalid format: ${format}`);
      }
    }

    // Example: "Jun 30"
    case 'monthDay':
      return (
        formatUtcDayWithDateFns(date, 'd MMM', getLocale()) ??
        new Date(date).toLocaleString(getLocale(), {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        })
      );

    // Example: "Jun 30, 1999"
    case 'localeShortUTC':
      return (
        formatUtcDayWithDateFns(date, 'PP', getLocale()) ??
        new Date(date).toLocaleDateString(getLocale(), {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'UTC',
        })
      );

    // Example: "Jun 1999"
    case 'monthYearUTC':
      return (
        formatUtcDayWithDateFns(date, 'MMM y', getLocale()) ??
        new Date(date).toLocaleDateString(getLocale(), {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      );

    // Example: "Q3 1999"
    case 'quarterYearUTC': {
      const quarter = Math.floor(new Date(date).getUTCMonth() / 3) + 1;
      return `Q${quarter} ${new Date(date).getUTCFullYear()}`;
    }

    // Example: "06-30-1999" (US) or "30-06-1999" (Europe)
    case 'localeNumericUTC':
    case DateFormat.LocaleNumeric: {
      const fnsLocale = dateFnsOnlyLocale(getLocale() ?? '');
      if (fnsLocale) {
        return formatUtcDayWithDateFns(
          date,
          numericDateFnsPattern(fnsLocale),
          getLocale(),
        )!
          .split(/[^0-9]+/)
          .filter(Boolean)
          .join('-');
      }
      const parts = localeNumericUtcFormatter(getLocale()).formatToParts(
        new Date(date),
      );
      return parts
        .filter(p => p.type !== 'literal')
        .map(p => p.value)
        .join('-');
    }

    // Example: "June 30, 1999" (US) or "30 June 1999" (Europe, etc)
    case 'localeUTC':
      return (
        formatUtcDayWithDateFns(date, 'PPP', getLocale()) ??
        new Date(date).toLocaleDateString(getLocale(), {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: 'UTC',
        })
      );

    // Example: "June 30, 1999" (US) or "30 June 1999" (Europe, etc).
    // UTC so date-only ISO strings do not shift a day. formatFeatureInfo uses
    // this for DataType.Date; no layer config sets that type today. A
    // timezone-less datetime (2023-06-30T00:00:00) still parses as local time.
    case 'locale':
      return (
        formatUtcDayWithDateFns(date, 'PPP', getLocale()) ??
        new Date(date).toLocaleString(getLocale(), {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: 'UTC',
        })
      );

    default:
      throw new Error(`Invalid format: ${format}`);
  }
};

/**
 * Date and time in the user's local time zone, with the zone name.
 * Example: "Dec 21, 2026, 9:00 AM GMT+13" (US English).
 */
export const formatPublicationDateTime = (
  date: Date,
  dateLocale: string = 'default',
  // Defaults to the requester's time zone. Only tests should pass this.
  timeZone?: string,
): string => {
  const locale =
    dateLocale === 'default' ? resolveDefaultDateLocale() : dateLocale;
  const fnsLocale = locale ? dateFnsOnlyLocale(locale) : undefined;
  if (fnsLocale) {
    // Read the wall-clock time and zone name in `timeZone` with Intl, then
    // let date-fns write it in a locale Intl lacks.
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hourCycle: 'h23',
        timeZoneName: 'short',
        timeZone,
      })
        .formatToParts(date)
        .map(part => [part.type, part.value]),
    );
    const wallClock = new Date(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    return `${formatDateFns(wallClock, 'PP p', { locale: fnsLocale })} ${parts.timeZoneName}`;
  }
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  });
};

export const getTimeInMilliseconds = (date: string | number) =>
  new Date(date).getTime();

/**
 * Format a date coverage range for display.
 * @param startDate - Start date timestamp
 * @param endDate - End date timestamp
 * @param format - Date format to use (default: DayFirstHyphenMonthName)
 * @returns Formatted range string or null if dates are missing
 */
export function formatCoverageRange(
  startDate?: number,
  endDate?: number,
  format: Parameters<
    typeof getFormattedDate
  >[1] = DateFormat.DayFirstHyphenMonthName,
  dateLocale: string = 'default',
): string | null {
  if (!startDate || !endDate) {
    return null;
  }

  const startFormatted = getFormattedDate(
    startDate,
    format,
    dateLocale,
  ) as string;
  const endFormatted = getFormattedDate(endDate, format, dateLocale) as string;

  // If start and end are the same day, just show one date
  if (startFormatted === endFormatted) {
    return startFormatted ?? '';
  }

  return `${startFormatted} – ${endFormatted}`;
}

/**
 * Format layer coverage information as a single text string.
 * Used for both title placeholders and footer text.
 *
 * - Single layer: returns just the range (e.g., "11-Sept-2025 – 10-Oct-2025")
 * - Multiple layers: includes layer titles (e.g., "Rainfall: 11-Sept-2025 – 10-Oct-2025; IPC: 15-Sept-2025 – 20-Oct-2025")
 *
 * @param layersCoverage - Array of layer coverage objects
 * @param t - Optional translation function for layer titles
 * @param format - Date format to use (default: DayFirstHyphenMonthName)
 * @returns Formatted coverage string or null if no valid coverage
 */
export function formatCoverageText(
  layersCoverage: Array<{
    layerTitle?: string;
    startDate?: number;
    endDate?: number;
  }>,
  t?: (key: string) => string,
  format?: Parameters<typeof getFormattedDate>[1],
  dateLocaleOverride?: string,
): string | null {
  const translate = t ?? ((s: string) => s);
  // 'default' resolves to the shared date locale in getFormattedDate.
  const dateLocale = dateLocaleOverride ?? 'default';

  const layersWithCoverage = layersCoverage
    .map(coverage => ({
      title: coverage.layerTitle,
      range: formatCoverageRange(
        coverage.startDate,
        coverage.endDate,
        format,
        dateLocale,
      ),
    }))
    .filter(item => item.range !== null);

  if (layersWithCoverage.length === 0) {
    return null;
  }

  // Single layer: just show the range
  if (layersWithCoverage.length === 1) {
    return layersWithCoverage[0].range;
  }

  // Multiple layers: show layer titles with ranges
  return layersWithCoverage
    .map(item => `${translate(item.title ?? '')}: ${item.range}`)
    .join('; ');
}

export const SEASON_MAP: [number, number][] = [
  [0, 2],
  [3, 5],
  [6, 8],
  [9, 11],
];

export const constructDateFromSeason = (
  date: Date,
  season: SeasonBoundsConfig,
): SeasonBounds => {
  const startCurrentYear = new Date(
    `${date.getUTCFullYear()}-${season.start}T12:00:00Z`,
  ).getTime();
  const endCurrentYear = new Date(
    `${date.getUTCFullYear()}-${season.end}T12:00:00Z`,
  ).getTime();
  const startPreviousYear = new Date(
    `${date.getUTCFullYear() - 1}-${season.start}T12:00:00Z`,
  ).getTime();
  const endNextYear = new Date(
    `${date.getUTCFullYear() + 1}-${season.end}T12:00:00Z`,
  ).getTime();

  return endCurrentYear >= startCurrentYear
    ? { start: new Date(startCurrentYear), end: new Date(endCurrentYear) }
    : date.getTime() >= startCurrentYear
      ? { start: new Date(startCurrentYear), end: new Date(endNextYear) }
      : { start: new Date(startPreviousYear), end: new Date(endCurrentYear) };
};

/**
 * Get the start and end date of the season for a given date.
 * @param date The date to get the season for.
 * @param seasonBounds The season bounds to use (optional) formatted as "MMMM-DD"
 * @returns The start and end date of the season or null if no matching season is found.
 */
export const getSeasonBounds = (
  date: Date,
  seasonBounds?: SeasonBoundsConfig[],
): SeasonBounds | null => {
  if (seasonBounds) {
    const foundSeason = seasonBounds.find(season => {
      const { start, end } = constructDateFromSeason(date, season);
      return date >= start && date <= end;
    });
    if (foundSeason) {
      return constructDateFromSeason(date, foundSeason);
    }
    return null;
  }
  const monthIndex = date.getUTCMonth();
  const foundSeason = SEASON_MAP.find(
    season => season[0] <= monthIndex && monthIndex <= season[1],
  ) as [number, number];
  return {
    start: new Date(Date.UTC(date.getUTCFullYear(), foundSeason[0], 1)),
    end: new Date(Date.UTC(date.getUTCFullYear(), foundSeason[1] + 1, 1)),
  };
};

/**
 * Return the closest date from a given list of available dates
 * @param date
 * @param availableDates
 * @return date as milliseconds
 */
export function findClosestDate(
  date: number,
  availableDates: ReturnType<Date['getTime']>[],
) {
  // TODO - better handle empty arrays.
  if (availableDates.length === 0) {
    return date;
  }

  const reducerFunc = (
    closest: ReturnType<Date['getTime']>,
    current: ReturnType<Date['getTime']>,
  ) => {
    const diff = Math.abs(current - date);
    const closestDiff = Math.abs(closest - date);

    if (diff < closestDiff) {
      return current;
    }

    return closest;
  };

  return availableDates.reduce(reducerFunc);
}

export function getLatestPeriodRange(
  latestDate: number,
  period: ChartLatestPeriod,
): { startDate: number; endDate: number } {
  const d = new Date(latestDate);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();

  let start: number;
  if (period === ChartLatestPeriod.QUARTER) {
    start = Date.UTC(y, m - 3, day, 12);
  } else if (period === ChartLatestPeriod.YEAR) {
    start = Date.UTC(y - 1, m, day, 12);
  } else {
    start = Date.UTC(y, m - 1, day, 12);
  }
  return { startDate: start, endDate: latestDate };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Format a chart axis/tooltip label for display. Plain ISO dates
 * (`YYYY-MM-DD`) are shown as `07-Nov-1992` (month name follows dateLocale),
 * or `07-Nov` when `omitYear` is set (axis ticks of single-year charts).
 * Anything else (categories, datetimes) is returned unchanged. Chart data
 * itself keeps ISO strings so sorting, past/future checks and CSV downloads
 * are unaffected.
 */
export function formatChartDateLabel<T>(
  value: T,
  dateLocale: string,
  omitYear = false,
): T | string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return value;
  }
  return (
    getFormattedDate(
      value,
      omitYear ? 'dayMonthNameUTC' : DateFormat.DayFirstHyphenMonthName,
      dateLocale,
    ) ?? value
  );
}

/** True when all ISO date labels fall in one year (so ticks can omit it). */
export function chartLabelsShareYear(labels: readonly unknown[]): boolean {
  const years = new Set(
    labels
      .filter((l): l is string => typeof l === 'string' && ISO_DATE_RE.test(l))
      .map(l => l.slice(0, 4)),
  );
  return years.size <= 1;
}
