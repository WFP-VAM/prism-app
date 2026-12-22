import timezoneMock from 'timezone-mock';

import { formatTimePeriodString } from './utils';

// Display dates are wrapped in an LTR isolate (see getFormattedDate).
const ltr = (s: string) => `\u2066${s}\u2069`;

afterEach(() => {
  timezoneMock.unregister();
});

// Chart requests use the UTC day, so the period label must show it too.
// 12:00 UTC is already the next local day at UTC+12 and beyond.
test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
  'labels the UTC days in %s',
  timezone => {
    timezoneMock.register(timezone);
    expect(
      formatTimePeriodString(
        Date.UTC(2024, 5, 1, 12),
        Date.UTC(2024, 5, 30, 12),
        'en-US',
      ),
    ).toBe(`${ltr('01-Jun-2024')} - ${ltr('30-Jun-2024')}`);
  },
);
