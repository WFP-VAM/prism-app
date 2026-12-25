import {
  chartLabelsShareYear,
  formatChartDateLabel,
  formatPublicationDateTime,
  getFormattedDate,
  isolateLtr,
} from './date-utils';
import {
  getCurrentDateLocale,
  getNumericDateInputFormat,
  getNumericDatePlaceholder,
  resolveDateLocale,
  toDatePickerLocale,
} from './dateLocale';
import { DateFormat } from './name-utils';

describe('resolveDateLocale', () => {
  it('follows the browser English variant when English is selected', () => {
    expect(resolveDateLocale('en', ['en-GB', 'en-US'])).toBe('en-GB');
    expect(resolveDateLocale('en', ['en-US'])).toBe('en-US');
    expect(resolveDateLocale('en', ['fr-FR', 'en-AU'])).toBe('en-AU');
  });

  it('falls back to en-GB when the browser has no English locale', () => {
    expect(resolveDateLocale('en', ['fr-FR'])).toBe('en-GB');
    expect(resolveDateLocale('en', [])).toBe('en-GB');
  });

  it('uses the translation date_locale for other languages', () => {
    expect(resolveDateLocale('fr', ['en-US'])).toBe('fr');
  });
});

/** Hyphenated display dates are wrapped so RTL text cannot reorder them. */
const ltr = (text: string) => `\u2066${text}\u2069`;

describe('formatChartDateLabel', () => {
  it('formats ISO dates in the given locale', () => {
    expect(formatChartDateLabel('1999-06-30', 'en-US')).toBe(
      ltr('30-Jun-1999'),
    );
    expect(formatChartDateLabel('1999-06-30', 'fr')).toBe(ltr('30-juin-1999'));
    expect(formatChartDateLabel('1999-06-30', 'en-US', true)).toBe(
      ltr('30-Jun'),
    );
    // Abbreviation dots are dropped: '07-nov-1992', not '07-nov.-1992'.
    expect(formatChartDateLabel('1992-11-07', 'fr')).toBe(ltr('07-nov-1992'));
    expect(formatChartDateLabel('1992-11-07', 'ru')).toBe(ltr('07-нояб-1992'));
  });

  it('keeps an Arabic hyphenated date in logical day-month-year order', () => {
    const formatted = getFormattedDate(
      Date.UTC(2026, 10, 21),
      DateFormat.DayFirstHyphenMonthName,
      'ar',
    );
    expect(formatted?.startsWith('\u2066')).toBe(true);
    expect(formatted?.endsWith('\u2069')).toBe(true);
    expect(formatted?.replace(/[\u2066\u2069]/g, '')).toMatch(/^21-.+-2026$/);
  });

  it('leaves non-date labels unchanged', () => {
    expect(formatChartDateLabel('Rainfall', 'en-GB')).toBe('Rainfall');
    expect(formatChartDateLabel('1999-06-30 12:00', 'en-GB')).toBe(
      '1999-06-30 12:00',
    );
    expect(formatChartDateLabel(42, 'en-GB')).toBe(42);
  });
});

describe('toDatePickerLocale', () => {
  it('uses exact, then base-language, then en', () => {
    expect(toDatePickerLocale('en-GB')).toBe('en-GB');
    expect(toDatePickerLocale('fr-CA')).toBe('fr');
    expect(toDatePickerLocale('so')).toBe('en-GB');
    expect(toDatePickerLocale('ar')).toBe('ar');
    expect(toDatePickerLocale('ar-EG')).toBe('ar');
  });

  it('maps unregistered English variants by day/month order, not to en-US', () => {
    expect(toDatePickerLocale('en-SG')).toBe('en-GB');
    expect(toDatePickerLocale('en-150')).toBe('en-GB');
    expect(toDatePickerLocale('en-PH')).toBe('en-US');
  });
});

describe('getNumericDatePlaceholder', () => {
  it('follows locale field order', () => {
    expect(getNumericDatePlaceholder('en-US')).toBe('mm/dd/yyyy');
    expect(getNumericDatePlaceholder('en-GB')).toBe('dd/mm/yyyy');
  });
});

describe('date locale resolution', () => {
  const languagesSpy = jest.spyOn(window.navigator, 'languages', 'get');

  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  afterAll(() => languagesSpy.mockRestore());

  it('getCurrentDateLocale honours a supported ?dateLocale= value', () => {
    languagesSpy.mockReturnValue(['en-GB']);
    window.history.pushState({}, '', '/?dateLocale=en-US');
    expect(getCurrentDateLocale()).toBe('en-US');
  });

  it('getCurrentDateLocale ignores an invalid ?dateLocale=', () => {
    languagesSpy.mockReturnValue(['en-GB']);
    window.history.pushState({}, '', '/?dateLocale=not-a-locale');
    expect(getCurrentDateLocale()).toBe('en-GB');
  });

  it('uses the shared date locale, not a fixed en-US', () => {
    languagesSpy.mockReturnValue(['en-GB']);
    const date = Date.UTC(1999, 5, 30);
    expect(getFormattedDate(date, 'localeNumericUTC')).toBe('30-06-1999');
    expect(getFormattedDate(date, 'localeShortUTC')).toBe('30 Jun 1999');
    expect(getFormattedDate(date, 'monthDay')).toBe('30 Jun');
  });

  it('formats monthDay in UTC', () => {
    languagesSpy.mockReturnValue(['en-US']);
    expect(getFormattedDate(Date.UTC(1999, 5, 30, 0, 30), 'monthDay')).toBe(
      'Jun 30',
    );
  });
});

describe('getNumericDateInputFormat', () => {
  it.each([
    ['en-US', 'MM/dd/yyyy'],
    ['en-GB', 'dd/MM/yyyy'],
    // Not registered with date-fns: must not fall back to en-US order.
    ['en-SG', 'dd/MM/yyyy'],
    ['so', 'dd/MM/yyyy'],
    ['ar', 'dd/MM/yyyy'],
    ['ru', 'dd.MM.yyyy'],
    ['mn', 'yyyy.MM.dd'],
  ])('%s -> %s', (locale, expected) => {
    expect(getNumericDateInputFormat(locale)).toBe(expected);
  });

  it('always agrees with the placeholder', () => {
    ['en-US', 'en-GB', 'en-SG', 'ar', 'so', 'ru', 'mn', 'km', 'fr'].forEach(
      locale => {
        expect(getNumericDatePlaceholder(locale)).toBe(
          getNumericDateInputFormat(locale).replace(/'/g, '').toLowerCase(),
        );
      },
    );
  });
});

describe('chartLabelsShareYear', () => {
  it('is true only when all ISO date labels share a year', () => {
    expect(chartLabelsShareYear(['2024-01-01', '2024-12-31'])).toBe(true);
    expect(chartLabelsShareYear(['2023-12-31', '2024-01-01'])).toBe(false);
    expect(chartLabelsShareYear(['Rainfall', 'Temp'])).toBe(true);
  });
});

// Chrome's Intl has no Khmer or Mongolian data, while Node's ICU does, so
// drop them from Intl here to test what Chrome users see.
describe('locales Intl lacks but date-fns supports (Chrome: km, mn)', () => {
  const intlMissing = new Set(['km', 'mn']);
  // Chrome formats an unknown locale in its default one (English).
  const chromeLocale = (locale?: Intl.LocalesArgument) =>
    typeof locale === 'string' && intlMissing.has(locale) ? 'en-US' : locale;
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    const supportedLocalesOf = Intl.DateTimeFormat.supportedLocalesOf;
    const { toLocaleString, toLocaleDateString } = Date.prototype;
    spies.push(
      jest
        .spyOn(Intl.DateTimeFormat, 'supportedLocalesOf')
        .mockImplementation((requested, options) =>
          supportedLocalesOf(requested, options).filter(
            l => !intlMissing.has(l),
          ),
        ),
      jest
        .spyOn(Date.prototype, 'toLocaleString')
        .mockImplementation(function toLocaleStringInChrome(
          this: Date,
          locale?: Intl.LocalesArgument,
          options?: Intl.DateTimeFormatOptions,
        ) {
          return toLocaleString.call(this, chromeLocale(locale), options);
        }),
      jest
        .spyOn(Date.prototype, 'toLocaleDateString')
        .mockImplementation(function toLocaleDateStringInChrome(
          this: Date,
          locale?: Intl.LocalesArgument,
          options?: Intl.DateTimeFormatOptions,
        ) {
          return toLocaleDateString.call(this, chromeLocale(locale), options);
        }),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach(spy => spy.mockRestore());
  });

  it('keeps the translation date_locale instead of falling back to en-GB', () => {
    expect(Intl.DateTimeFormat.supportedLocalesOf(['km', 'mn'])).toEqual([]);
    expect(resolveDateLocale('km', ['en-US'])).toBe('km');
    expect(resolveDateLocale('mn', ['en-US'])).toBe('mn');
  });

  it('uses the date-fns locale for the date picker and timeline', () => {
    expect(toDatePickerLocale('km')).toBe('km');
    expect(toDatePickerLocale('mn')).toBe('mn');
  });

  it('takes the typed-input format and placeholder from date-fns', () => {
    expect(getNumericDateInputFormat('km')).toBe('dd/MM/yyyy');
    expect(getNumericDateInputFormat('mn')).toBe('yyyy.MM.dd');
    expect(getNumericDatePlaceholder('mn')).toBe('yyyy.mm.dd');
  });

  it('takes month names from date-fns in display dates', () => {
    const date = Date.UTC(2026, 10, 21, 12);
    expect(
      getFormattedDate(date, DateFormat.DayFirstHyphenMonthName, 'km'),
    ).toBe(isolateLtr('21-វិច្ឆិកា-2026'));
    expect(
      getFormattedDate(date, DateFormat.DayFirstHyphenMonthName, 'mn'),
    ).toBe(isolateLtr('21-11-р сар-2026'));
    expect(new Date(date).toLocaleString('km', { month: 'short' })).toBe('Nov');
    expect(formatChartDateLabel('2026-11-21', 'km', true)).toBe(
      isolateLtr('21-វិច្ឆិកា'),
    );
  });

  it('formats Intl-based dates with date-fns', () => {
    const date = Date.UTC(2026, 10, 21, 12);
    expect(getFormattedDate(date, 'monthYearUTC', 'km')).toBe('វិច្ឆិកា 2026');
    expect(getFormattedDate(date, 'localeShortUTC', 'km')).toBe(
      '21 វិច្ឆិកា 2026',
    );
    expect(getFormattedDate(date, 'monthDay', 'mn')).toBe('21 11-р сар');
    expect(getFormattedDate(date, 'localeNumericUTC', 'mn')).toBe('2026-11-21');
    expect(getFormattedDate(date, 'localeNumericUTC', 'km')).toBe('21-11-2026');
  });

  it('writes report publication dates with date-fns', () => {
    // 20 Dec 2026, 20:00 UTC is 21 Dec, 09:00 in New Zealand (UTC+13).
    const now = new Date(Date.UTC(2026, 11, 20, 20));
    expect(formatPublicationDateTime(now, 'km', 'Pacific/Auckland')).toBe(
      '21 ធ្នូ 2026 9:00 ព្រឹក GMT+13',
    );
  });
});

describe('formatFeatureInfo dates', () => {
  it('formats DataType.Date values like other display dates', () => {
    const { formatFeatureInfo } = require('./server-utils');

    const { DataType } = require('../config/types');
    expect(formatFeatureInfo('1992-11-07T00:00:00+00:00', DataType.Date)).toBe(
      getFormattedDate(
        '1992-11-07',
        DateFormat.DayFirstHyphenMonthName,
        getCurrentDateLocale(),
      ),
    );
    expect(
      formatFeatureInfo('1992-11-07T00:00:00+00:00', DataType.Date),
    ).toContain('07-Nov-1992');
  });
});
