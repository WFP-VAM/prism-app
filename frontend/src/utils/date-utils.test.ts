import { ChartLatestPeriod } from 'config/types';
import timezoneMock from 'timezone-mock';

import {
  binaryFind,
  datesAreEqualWithoutTime,
  dateWithoutTime,
  dayKeyInTimeZone,
  earliestPickerDate,
  findClosestDate,
  formatPublicationDateTime,
  generateDateItemsRange,
  generateDatesRange,
  getFormattedDate,
  getLatestPeriodRange,
  getTimeInMilliseconds,
  latestSelectableDate,
  pickerDateToUtcNoon,
  pickerDayFilter,
  pickerDayKey,
  StartEndDate,
  todayOrLatestPickerDate,
  utcTimestampToPickerDate,
} from './date-utils';

describe('Test buildDateItemsFromStartEndDates', () => {
  test('should return empty', () => {
    // Act
    expect(generateDateItemsRange([])).toEqual([]);
  });

  test('should return an array of DateItems for a 5-day range', () => {
    // Arrange
    const startDate0 = new Date('2018-02-01').getTime();
    const endDate0 = new Date('2018-02-05').getTime();
    const dateRanges: StartEndDate[] = [
      {
        startDate: startDate0,
        endDate: endDate0,
      },
    ];

    // Act
    expect(generateDateItemsRange(dateRanges)).toEqual([
      {
        displayDate: new Date('2018-02-01').getTime(),
        queryDate: startDate0,
        startDate: startDate0,
        endDate: endDate0,
      },
      {
        displayDate: new Date('2018-02-02').getTime(),
        queryDate: startDate0,
        startDate: startDate0,
        endDate: endDate0,
      },
      {
        displayDate: new Date('2018-02-03').getTime(),
        queryDate: startDate0,
        startDate: startDate0,
        endDate: endDate0,
      },
      {
        displayDate: new Date('2018-02-04').getTime(),
        queryDate: startDate0,
        startDate: startDate0,
        endDate: endDate0,
      },
      {
        displayDate: new Date('2018-02-05').getTime(),
        queryDate: startDate0,
        startDate: startDate0,
        endDate: endDate0,
      },
    ]);
  });
});

describe('Binary search in ordered arrays of timestamps', () => {
  test('should return the index of found element', () => {
    const arr = [
      1701160000000, 1702160000000, 1703160000000, 1703460000000, 1705160000000,
      1705395000000, 1706160000000, 1715160000000, 1725160000000, 1735160000000,
    ];
    arr.forEach((elem, i) => {
      const idx = binaryFind<number>(arr, elem, x => x);
      expect(idx).toEqual(i);
    });
    // look for missing value
    expect(binaryFind<number>(arr, 42, x => x)).toEqual(-1);
  });
});

const defaultFormatTests = [
  [1641158400000, '2022-01-02'],
  [1642387200000, '2022-01-17'],
  [1644556800000, '2022-02-11'],
  [1644710400000, '2022-02-13'],
  [1643059200000, '2022-01-24'],
  [1643932800000, '2022-02-04'],
  [1642060800000, '2022-01-13'],
  [1643222400000, '2022-01-26'],
  [1644307200000, '2022-02-08'],
  [1641312000000, '2022-01-04'],
  [1643145600000, '2022-01-25'],
  [1642022400000, '2022-01-12'],
  [1642137600000, '2022-01-14'],
  [1642214400000, '2022-01-15'],
  [1644864000000, '2022-02-14'],
  [1644979200000, '2022-02-16'],
  [1643356800000, '2022-01-28'],
  [1642512000000, '2022-01-18'],
  [1644393600000, '2022-02-09'],
  [1644614400000, '2022-02-11'],
  [1709164800000, '2024-02-29'],
];

test.each(defaultFormatTests)(
  'Test getFormattedDate default',
  (input, expected) => {
    expect(expected).toEqual(getFormattedDate(input, 'default'));
  },
);

const snakeFormateTests = [
  [1641158400000, '2022_01_02'],
  [1642387200000, '2022_01_17'],
  [1644556800000, '2022_02_11'],
  [1644710400000, '2022_02_13'],
  [1643059200000, '2022_01_24'],
  [1643932800000, '2022_02_04'],
  [1642060800000, '2022_01_13'],
  [1643222400000, '2022_01_26'],
  [1644307200000, '2022_02_08'],
  [1641312000000, '2022_01_04'],
  [1643145600000, '2022_01_25'],
  [1642022400000, '2022_01_12'],
  [1642137600000, '2022_01_14'],
  [1642214400000, '2022_01_15'],
  [1644864000000, '2022_02_14'],
  [1644979200000, '2022_02_16'],
  [1643356800000, '2022_01_28'],
  [1642512000000, '2022_01_18'],
  [1644393600000, '2022_02_09'],
  [1644614400000, '2022_02_11'],
];

test.each(snakeFormateTests)(
  'Test getFormattedDate snake',
  (input, expected) => {
    expect(expected).toEqual(getFormattedDate(input, 'snake'));
  },
);

const isoDates = [
  ['2024-02-02T13:44:24.164Z', 1706881464164],
  ['2024-03-15T08:30:45.789Z', 1710491445789],
  ['2024-04-28T16:12:30.502Z', 1714320750502],
  ['2024-05-10T10:20:15.321Z', 1715336415321],
  ['2024-06-23T21:05:40.876Z', 1719176740876],
  ['2024-07-06T14:28:56.435Z', 1720276136435],
  ['2024-08-19T09:16:27.653Z', 1724058987653],
  ['2024-09-01T12:40:18.924Z', 1725194418924],
  ['2024-10-14T18:55:33.701Z', 1728932133701],
  ['2024-11-26T23:09:47.480Z', 1732662587480],
  ['2025-01-08T03:30:22.115Z', 1736307022115],
  ['2025-02-21T06:14:11.992Z', 1740118451992],
  ['2025-03-06T19:27:36.875Z', 1741289256875],
  ['2025-04-19T08:09:14.222Z', 1745050154222],
  ['2025-05-02T13:52:09.557Z', 1746193929557],
  ['2025-06-15T17:36:55.333Z', 1750009015333],
  ['2025-07-28T10:45:29.987Z', 1753699529987],
  ['2025-08-10T22:08:03.654Z', 1754863683654],
  ['2025-09-23T05:51:48.765Z', 1758606708765],
  ['2025-10-06T14:23:59.400Z', 1759760639400],
];

test.each(isoDates)('Test getTimeInMilliseconds', (input, expected) => {
  expect(expected).toEqual(getTimeInMilliseconds(input as string));
});

test('Test generateDatesRange', () => {
  const ret = generateDatesRange(
    new Date('2023-02-02'),
    new Date('2023-02-13'),
  );
  expect(ret).toEqual([
    1675296000000, 1675382400000, 1675468800000, 1675555200000, 1675641600000,
    1675728000000, 1675814400000, 1675900800000, 1675987200000, 1676073600000,
    1676160000000, 1676246400000,
  ]);
});

describe('dateWithoutTime / datesAreEqualWithoutTime (PR #1781 calendar & intersection)', () => {
  test('datesAreEqualWithoutTime matches equality of dateWithoutTime keys', () => {
    const sameUtcDay: [number | Date, number | Date][] = [
      [Date.UTC(2024, 8, 1, 12, 0, 0), Date.UTC(2024, 8, 1, 23, 59, 59, 999)],
      [
        new Date('2024-09-01T12:00:00.000Z'),
        new Date('2024-09-01T00:00:00.000Z'),
      ],
    ];
    for (const [a, b] of sameUtcDay) {
      expect(datesAreEqualWithoutTime(a, b)).toBe(true);
      expect(dateWithoutTime(a)).toBe(dateWithoutTime(b));
    }

    const differentUtcDay: [number | Date, number | Date][] = [
      [Date.UTC(2024, 8, 1, 12, 0, 0), Date.UTC(2024, 8, 2, 0, 0, 0, 0)],
    ];
    for (const [a, b] of differentUtcDay) {
      expect(datesAreEqualWithoutTime(a, b)).toBe(false);
      expect(dateWithoutTime(a)).not.toBe(dateWithoutTime(b));
    }
  });

  test('DatePicker filterDate uses same keys as timeline: UTC-noon layer ts vs selectedPickerDate shape', () => {
    // global-setup.cjs sets TZ=UTC for Jest; DateSelector builds picker day from UTC Y/M/D like below.
    expect(process.env.TZ).toBe('UTC');

    const layerDisplayMs = Date.UTC(2024, 8, 1, 12, 0, 0);
    const pickerDay = utcTimestampToPickerDate(layerDisplayMs);

    const includedDatesSet = new Set([dateWithoutTime(layerDisplayMs)]);
    expect(includedDatesSet.has(pickerDayKey(pickerDay))).toBe(true);
  });
});

describe('date picker days across timezones', () => {
  // Layer dates are 12:00 UTC. The picker shows that UTC day as a local date.
  // At UTC+12 and beyond, local midnight of that day is the previous UTC day.
  const layerDisplayMs = Date.UTC(2024, 5, 1, 12, 0, 0);

  afterEach(() => {
    timezoneMock.unregister();
  });

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'maps the picker day back to 12:00 UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      const pickerDay = utcTimestampToPickerDate(layerDisplayMs);

      expect(pickerDay.getFullYear()).toBe(2024);
      expect(pickerDay.getMonth()).toBe(5);
      expect(pickerDay.getDate()).toBe(1);
      expect(pickerDayKey(pickerDay)).toBe(dateWithoutTime(layerDisplayMs));
      expect(pickerDateToUtcNoon(pickerDay).getTime()).toBe(layerDisplayMs);
    },
  );
});

describe('todayOrLatestPickerDate', () => {
  afterEach(() => {
    timezoneMock.unregister();
  });

  // 20:00 UTC on 4 Jun is 5 Jun at UTC+12 and beyond.
  const now = Date.UTC(2024, 5, 4, 20);
  const picker = (day: number) =>
    utcTimestampToPickerDate(Date.UTC(2024, 5, day, 12));

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    "uses today's UTC day in %s",
    timezone => {
      timezoneMock.register(timezone);
      const dates = [picker(1), picker(4), picker(5)];
      expect(pickerDayKey(todayOrLatestPickerDate(dates, now)!)).toBe(
        Date.UTC(2024, 5, 4),
      );
    },
  );

  test('falls back to the latest date before today, in any order', () => {
    const dates = [picker(3), picker(1), picker(6)];
    expect(pickerDayKey(todayOrLatestPickerDate(dates, now)!)).toBe(
      Date.UTC(2024, 5, 3),
    );
  });

  test('returns null when every date is after today or there are none', () => {
    expect(todayOrLatestPickerDate([picker(6)], now)).toBeNull();
    expect(todayOrLatestPickerDate([], now)).toBeNull();
  });
});

describe('pickerDayFilter and earliestPickerDate', () => {
  afterEach(() => {
    timezoneMock.unregister();
  });

  const picker = (day: number) =>
    utcTimestampToPickerDate(Date.UTC(2024, 5, day, 12));

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'enables only the available UTC days in %s',
    timezone => {
      timezoneMock.register(timezone);
      const filter = pickerDayFilter([picker(3), picker(1)]);
      // Calendar cells are local midnight.
      const cell = (day: number) => new Date(2024, 5, day);
      expect(filter(cell(1))).toBe(true);
      expect(filter(cell(2))).toBe(false);
      expect(filter(cell(3))).toBe(true);
    },
  );

  test('finds the earliest date in any order', () => {
    expect(pickerDayKey(earliestPickerDate([picker(3), picker(1)])!)).toBe(
      Date.UTC(2024, 5, 1),
    );
    expect(earliestPickerDate([])).toBeUndefined();
  });
});

describe('getFormattedDate across timezones', () => {
  // Layer dates are 12:00 UTC, which is the next local day at UTC+12 and beyond.
  const layerDate = Date.UTC(2026, 9, 1, 12, 0, 0);

  afterEach(() => {
    timezoneMock.unregister();
  });

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'formats the UTC day in %s',
    timezone => {
      timezoneMock.register(timezone);
      expect(getFormattedDate(layerDate, 'monthDay')).toBe('Oct 1');
      expect(getFormattedDate(layerDate, 'locale', 'en-US')).toBe(
        'October 1, 2026',
      );
    },
  );
});

describe('can find closest date', () => {
  test('findClosestDate', () => {
    const findClosestDateResult = new Date(
      findClosestDate(
        findClosestDateData.date,
        findClosestDateData.availableDates,
      ),
    ).toISOString();

    expect(findClosestDateResult).toBe(findClosestDateData.result);
  });

  const findClosestDateData = {
    date: 1702288800000,
    availableDates: [
      1689076800000, 1689940800000, 1690891200000, 1691755200000, 1692619200000,
      1693569600000, 1694433600000, 1695297600000, 1696161600000, 1697025600000,
      1697889600000, 1698840000000, 1699704000000, 1700568000000, 1701432000000,
      1702296000000, 1703160000000, 1704110400000, 1704974400000,
    ],
    result: '2023-12-11T12:00:00.000Z',
  };
});

describe('latestSelectableDate', () => {
  const now = Date.UTC(2026, 10, 21, 12);

  test('empty list returns now', () => {
    expect(latestSelectableDate([], now).getTime()).toBe(now);
  });

  test('all past dates return now', () => {
    const past = [
      Date.UTC(2026, 10, 1, 12),
      new Date(Date.UTC(2026, 10, 11, 12)),
    ];
    expect(latestSelectableDate(past, now).getTime()).toBe(now);
  });

  test('future dates return the latest timestamp', () => {
    const dates = [
      Date.UTC(2026, 10, 11, 12),
      new Date(Date.UTC(2026, 10, 25, 12)),
      Date.UTC(2026, 10, 21, 12),
    ];
    expect(latestSelectableDate(dates, now).getTime()).toBe(
      Date.UTC(2026, 10, 25, 12),
    );
  });
});

describe('getLatestPeriodRange', () => {
  const latestMay28 = Date.UTC(2026, 4, 28, 12);

  it('returns a rolling month ending at the latest date', () => {
    const { startDate, endDate } = getLatestPeriodRange(
      latestMay28,
      ChartLatestPeriod.MONTH,
    );
    expect(startDate).toBe(Date.UTC(2026, 3, 28, 12));
    expect(endDate).toBe(latestMay28);
  });

  it('returns a rolling quarter ending at the latest date', () => {
    const { startDate, endDate } = getLatestPeriodRange(
      latestMay28,
      ChartLatestPeriod.QUARTER,
    );
    expect(startDate).toBe(Date.UTC(2026, 1, 28, 12));
    expect(endDate).toBe(latestMay28);
  });

  it('returns a rolling year ending at the latest date', () => {
    const { startDate, endDate } = getLatestPeriodRange(
      latestMay28,
      ChartLatestPeriod.YEAR,
    );
    expect(startDate).toBe(Date.UTC(2025, 4, 28, 12));
    expect(endDate).toBe(latestMay28);
  });

  it('handles month rollover when rolling back one month', () => {
    const latestMar31 = Date.UTC(2026, 2, 31, 12);
    const { startDate, endDate } = getLatestPeriodRange(
      latestMar31,
      ChartLatestPeriod.MONTH,
    );
    expect(startDate).toBe(Date.UTC(2026, 2, 3, 12));
    expect(endDate).toBe(latestMar31);
  });
});

describe('formatPublicationDateTime', () => {
  // 20 Dec 2026, 20:00 UTC is 21 Dec, 09:00 in New Zealand (UTC+13).
  const now = new Date(Date.UTC(2026, 11, 20, 20));

  test('shows the requester time zone, not UTC', () => {
    expect(formatPublicationDateTime(now, 'en-US', 'Pacific/Auckland')).toBe(
      'Dec 21, 2026, 9:00 AM GMT+13',
    );
  });

  test('defaults to the local time zone (UTC in Jest)', () => {
    expect(formatPublicationDateTime(now, 'en-US')).toBe(
      'Dec 20, 2026, 8:00 PM UTC',
    );
  });
});

describe('dayKeyInTimeZone', () => {
  // 20 Dec 2026, 20:00 UTC is 21 Dec in New Zealand (UTC+13).
  const now = new Date(Date.UTC(2026, 11, 20, 20));

  test('returns the day in the given time zone', () => {
    expect(dayKeyInTimeZone(now, 'Pacific/Auckland')).toBe(
      Date.UTC(2026, 11, 21),
    );
    expect(dayKeyInTimeZone(now, 'America/Los_Angeles')).toBe(
      Date.UTC(2026, 11, 20),
    );
  });

  test('falls back to the local day (UTC in Jest)', () => {
    expect(dayKeyInTimeZone(now)).toBe(Date.UTC(2026, 11, 20));
    expect(dayKeyInTimeZone(now, 'Not/AZone')).toBe(Date.UTC(2026, 11, 20));
  });
});
