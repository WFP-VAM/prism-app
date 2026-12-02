import i18n, { registeredDatePickerLocales } from 'i18n';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { getFormattedDate } from './date-utils';

/** URL query param carrying the resolved date locale to export pages. */
export const EXPORT_DATE_LOCALE_PARAM = 'dateLocale';

/** Used when English is selected but the browser locale is not an English variant. */
const ENGLISH_FALLBACK_DATE_LOCALE = 'en-GB';

function isSupportedLocale(
  locale: string | null | undefined,
): locale is string {
  if (!locale) {
    return false;
  }
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
  } catch {
    return false;
  }
}

function browserLocales(): readonly string[] {
  if (typeof navigator === 'undefined') {
    return [];
  }
  return navigator.languages?.length
    ? navigator.languages
    : [navigator.language].filter(Boolean);
}

/**
 * Resolve the locale used to format dates.
 *
 * - English: follow the browser's English variant (en-US, en-GB, en-AU, ...)
 *   so numeric date order matches the user's region; fall back to en-GB when
 *   the browser prefers a non-English language (keeps English month names).
 * - Other languages: use the translation file's `date_locale`.
 */
export function resolveDateLocale(
  language: string | undefined = i18n.resolvedLanguage,
  locales: readonly string[] = browserLocales(),
): string {
  if (!language || language === 'en' || language.startsWith('en-')) {
    const englishVariant = locales.find(
      l => /^en(-|$)/i.test(l) && isSupportedLocale(l),
    );
    return englishVariant ?? ENGLISH_FALLBACK_DATE_LOCALE;
  }

  // Languages without their own `date_locale` inherit English's via fallback
  // (or via copied English keys for sidecar-only locales); ignore that.
  const translated = i18n.t('date_locale', { lng: language });
  if (isSupportedLocale(translated) && !/^en(-|$)/i.test(translated)) {
    return translated;
  }
  return isSupportedLocale(language) ? language : ENGLISH_FALLBACK_DATE_LOCALE;
}

/**
 * Date locale for the current view. Export pages honour `?dateLocale=` (set by
 * the user's browser when building export URLs, since the renderer's browser
 * locale may differ); otherwise it is resolved from the active language.
 */
export function useDateLocale(): string {
  const { i18n: i18nInstance } = useTranslation();
  // Read window.location rather than useLocation so this works in components
  // rendered outside the router (e.g. map popups).
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const language = i18nInstance.resolvedLanguage;

  return useMemo(() => {
    const fromUrl = new URLSearchParams(search).get(EXPORT_DATE_LOCALE_PARAM);
    if (isSupportedLocale(fromUrl)) {
      return fromUrl;
    }
    return resolveDateLocale(language);
  }, [search, language]);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Format a chart axis/tooltip label for display. Plain ISO dates
 * (`YYYY-MM-DD`) are shown in the user's date locale; anything else
 * (categories, datetimes) is returned unchanged. Chart data itself keeps ISO
 * strings so sorting, past/future checks and CSV downloads are unaffected.
 */
export function formatChartDateLabel<T>(
  value: T,
  dateLocale: string,
): T | string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return value;
  }
  return getFormattedDate(value, 'localeNumericUTC', dateLocale) ?? value;
}

/**
 * Map a date locale to a locale registered with react-datepicker: exact match
 * (e.g. `en-GB`), then the base language (e.g. `fr-CA` -> `fr`), else `en`.
 */
export function toDatePickerLocale(dateLocale: string): string {
  if (registeredDatePickerLocales.has(dateLocale)) {
    return dateLocale;
  }
  const base = dateLocale.split('-')[0];
  return registeredDatePickerLocales.has(base) ? base : 'en';
}

/** react-datepicker `locale` prop for the current view. */
export function useDatePickerLocale(): string {
  return toDatePickerLocale(useDateLocale());
}

/**
 * Placeholder for a numeric date input in the given locale, e.g.
 * `mm/dd/yyyy` (en-US) or `dd/mm/yyyy` (en-GB).
 */
export function getNumericDatePlaceholder(dateLocale: string): string {
  const tokens: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {
    day: 'dd',
    month: 'mm',
    year: 'yyyy',
  };
  return new Intl.DateTimeFormat(dateLocale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  })
    .formatToParts(Date.UTC(1999, 5, 30))
    .map(part => tokens[part.type] ?? part.value)
    .join('');
}
