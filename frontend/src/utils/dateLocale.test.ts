import { formatChartDateLabel, getFormattedDate } from './date-utils';
import {
  getCurrentDateLocale,
  getNumericDatePlaceholder,
  resolveDateLocale,
  toDatePickerLocale,
} from './dateLocale';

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

describe('formatChartDateLabel', () => {
  it('formats ISO dates in the given locale', () => {
    expect(formatChartDateLabel('1999-06-30', 'en-US')).toBe('06-30-1999');
    expect(formatChartDateLabel('1999-06-30', 'en-GB')).toBe('30-06-1999');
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
    expect(toDatePickerLocale('so')).toBe('en');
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
