import i18n, {
  locales as dateFnsLocales,
  registeredDatePickerLocales,
} from 'i18n';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  numericDateFnsPattern,
  setDateFnsOnlyLocaleResolver,
  setDefaultDateLocaleResolver,
} from './date-utils';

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

/**
 * True when the browser's Intl can't format this locale but date-fns can.
 * Chrome's Intl has no `km` (Khmer) or `mn` (Mongolian), which the app
 * supports through date-fns, so those dates must come from date-fns.
 */
function isDateFnsOnlyLocale(locale: string | null | undefined): boolean {
  return (
    !!locale &&
    !isSupportedLocale(locale) &&
    registeredDatePickerLocales.has(locale)
  );
}

/** A locale dates can be shown in: through Intl or through date-fns. */
function isDateLocale(locale: string | null | undefined): locale is string {
  return isSupportedLocale(locale) || isDateFnsOnlyLocale(locale);
}

setDateFnsOnlyLocaleResolver(locale =>
  isDateFnsOnlyLocale(locale) ? dateFnsLocales[locale] : undefined,
);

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
  if (isDateLocale(translated) && !/^en(-|$)/i.test(translated)) {
    return translated;
  }
  return isDateLocale(language) ? language : ENGLISH_FALLBACK_DATE_LOCALE;
}

function dateLocaleFromUrl(search: string): string | null {
  const fromUrl = new URLSearchParams(search).get(EXPORT_DATE_LOCALE_PARAM);
  return isDateLocale(fromUrl) ? fromUrl : null;
}

function currentSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

let cachedCurrentDateLocale:
  | {
      search: string;
      language: string | undefined;
      browser: string;
      locale: string;
    }
  | undefined;

/**
 * Date locale for the current page, outside React. Export pages honour
 * `?dateLocale=` (set by the user's browser when building export URLs, since
 * the renderer's browser locale may differ); otherwise it is resolved from the
 * active language. This is what `getFormattedDate` uses when no locale is given.
 */
export function getCurrentDateLocale(): string {
  const search = currentSearch();
  const language = i18n.resolvedLanguage;
  const browser = browserLocales().join('\0');
  if (
    cachedCurrentDateLocale?.search === search &&
    cachedCurrentDateLocale.language === language &&
    cachedCurrentDateLocale.browser === browser
  ) {
    return cachedCurrentDateLocale.locale;
  }
  const locale = dateLocaleFromUrl(search) ?? resolveDateLocale(language);
  cachedCurrentDateLocale = { search, language, browser, locale };
  return locale;
}

setDefaultDateLocaleResolver(getCurrentDateLocale);

/** Hook version of `getCurrentDateLocale`; re-renders on language change. */
export function useDateLocale(): string {
  const { i18n: i18nInstance } = useTranslation();
  // Read window.location rather than useLocation so this works in components
  // rendered outside the router (e.g. map popups).
  const search = currentSearch();
  const language = i18nInstance.resolvedLanguage;

  return useMemo(
    () => dateLocaleFromUrl(search) ?? resolveDateLocale(language),
    [search, language],
  );
}

/**
 * Map a date locale to a locale registered with react-datepicker / date-fns:
 * exact match (e.g. `en-GB`), then the base language (e.g. `fr-CA` -> `fr`).
 * English variants and unregistered languages (e.g. `en-SG`, `ar`, `so`)
 * fall back to the registered English locale with the same day/month order
 * (`en-GB` or `en-US`), never blindly to `en` (US order).
 */
export function toDatePickerLocale(dateLocale: string): string {
  if (registeredDatePickerLocales.has(dateLocale)) {
    return dateLocale;
  }
  const base = dateLocale.split('-')[0];
  if (base !== 'en' && registeredDatePickerLocales.has(base)) {
    return base;
  }
  const order = getNumericDateInputFormat(dateLocale);
  return order.startsWith('MM') ? 'en-US' : 'en-GB';
}

/** react-datepicker `locale` prop for the current view. */
export function useDatePickerLocale(): string {
  return toDatePickerLocale(useDateLocale());
}

/**
 * date-fns pattern for typing a numeric date in the given locale, e.g.
 * `MM/dd/yyyy` (en-US), `dd/MM/yyyy` (en-GB), `dd.MM.yyyy` (ru),
 * `yyyy.MM.dd` (mn). Field order and separators come from `Intl`, so they
 * match the placeholder exactly and don't depend on which date-fns locales
 * are registered (unregistered ones fall back to en-US formats). Locales only
 * date-fns supports (e.g. km, mn in Chrome) use the date-fns short pattern.
 */
export function getNumericDateInputFormat(dateLocale: string): string {
  if (isDateFnsOnlyLocale(dateLocale)) {
    return numericDateFnsPattern(dateFnsLocales[dateLocale]);
  }
  const tokens: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {
    day: 'dd',
    month: 'MM',
    year: 'yyyy',
  };
  const locale = isSupportedLocale(dateLocale)
    ? dateLocale
    : ENGLISH_FALLBACK_DATE_LOCALE;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
    // Latin digits so typed input can be parsed.
    numberingSystem: 'latn',
  })
    .formatToParts(Date.UTC(1999, 5, 30))
    .map(part => {
      const token = tokens[part.type];
      if (token) {
        return token;
      }
      // Drop bidi marks (e.g. Arabic); quote any letters so date-fns
      // treats them as literal text.
      const literal = part.value.replace(/[\u200e\u200f\u061c]/g, '');
      return /[a-z]/i.test(literal)
        ? `'${literal.replace(/'/g, "''")}'`
        : literal;
    })
    .join('');
}

/**
 * Placeholder matching `getNumericDateInputFormat`, e.g. `mm/dd/yyyy`.
 */
export function getNumericDatePlaceholder(dateLocale: string): string {
  return getNumericDateInputFormat(dateLocale).replace(/'/g, '').toLowerCase();
}
