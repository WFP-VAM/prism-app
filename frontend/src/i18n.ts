import { extractTranslationItems } from 'config/config.test.utils';
import {
  ar,
  enAU,
  enCA,
  enGB,
  enIE,
  enIN,
  enNZ,
  enUS,
  enZA,
  es,
  fr,
  km,
  mn,
  pt,
  ru,
} from 'date-fns/locale';
import i18n from 'i18next';
import { get, merge } from 'lodash';
import { registerLocale } from 'react-datepicker';
import { initReactI18next, useTranslation } from 'react-i18next';

import { appConfig, getRawLayers, safeCountry, translation } from './config';

const TRANSLATION_DEBUG = false;
const layers = getRawLayers(safeCountry, true);
// Register other date locales to be used by our DatePicker
// TODO - extract registerLocale  imports and loading into a separate file for clarity.
// Test for missing locales
const datePickerLocales = {
  en: enUS,
  'en-US': enUS,
  'en-GB': enGB,
  'en-AU': enAU,
  'en-CA': enCA,
  'en-IE': enIE,
  'en-IN': enIN,
  'en-NZ': enNZ,
  'en-ZA': enZA,
  fr,
  km,
  pt,
  es,
  ru,
  mn,
  ar,
};
Object.entries(datePickerLocales).forEach(([name, locale]) =>
  registerLocale(name, locale),
);
/** Locale names registered with react-datepicker. */
export const registeredDatePickerLocales: ReadonlySet<string> = new Set(
  Object.keys(datePickerLocales),
);

export type i18nTranslator = (typeof i18n)['t'];

export const appResources = {
  en: {
    translation: {
      date_locale: 'en',
      Today: 'Today',
      about: 'about',
      'Tap the map to select': 'Tap the map to select',
      'Click the map to select': 'Click the map to select',
      Prism: 'Prism',
    },
  },
};

// Translations are expected to take the form {"fr": {"english sentence": "french translation", ...}
export const formattedTranslation = Object.keys(translation).reduce(
  (a, v) => ({ ...a, [v]: { translation: translation[v] } }),
  {},
);

const englishKeys = Object.keys(translation)
  .flatMap(language => Object.keys(translation[language]))
  .reduce(
    (previousKeys, currentKey) => ({
      ...previousKeys,
      [currentKey]: currentKey,
    }),
    {},
  );

type ResourceBundle = { translation: Record<string, string> };

const mergedResources: Record<string, ResourceBundle> = merge(
  {
    en: { translation: englishKeys },
  },
  appResources,
  formattedTranslation,
);

// Sidecar-only locales (e.g. universal `zh`) have no UI translation file. An
// empty namespace makes i18next resolve to fallbackLng (`en`), so the language
// dropdown and admin-name sidecars never activate the selected locale.
export const resources: Record<string, ResourceBundle> = Object.fromEntries(
  Object.entries(mergedResources).map(([lng, bundle]) => {
    if (lng === 'en' || Object.keys(bundle.translation).length > 0) {
      return [lng, bundle];
    }
    return [lng, { ...bundle, translation: { ...englishKeys } }];
  }),
);

export const languages = Object.keys(resources);

const isDevelopment = ['development'].includes(process.env.NODE_ENV || '');

const missingKeys: Record<string, string[]> = { en: [] };
if (TRANSLATION_DEBUG || isDevelopment) {
  const itemsToTranslate: string[] = extractTranslationItems(appConfig, layers);
  itemsToTranslate.forEach(item => {
    if (
      item !== '' &&
      !Object.prototype.hasOwnProperty.call(resources.en.translation, item)
    ) {
      missingKeys.en.push(item);
    }
  });

  // eslint-disable-next-line no-console
  console.log('Missing translation keys:', missingKeys.en);
}

function getInitialLanguage(): string {
  try {
    const saved = localStorage.getItem('userLanguage');
    if (saved && languages.includes(saved)) {
      return saved;
    }
  } catch {
    // localStorage can throw in privacy mode
  }
  const defaultLocale = get(appConfig, 'defaultLanguage', 'en');
  return languages.includes(defaultLocale) ? defaultLocale : 'en';
}

function logMissingKey(lng: string, key: string) {
  if (TRANSLATION_DEBUG || isDevelopment) {
    if (!missingKeys[lng]) {
      missingKeys[lng] = [];
    }

    if (!missingKeys[lng].includes(key) && key !== '') {
      missingKeys[lng].push(key);
      // eslint-disable-next-line no-console
      console.log('Missing keys:', missingKeys[lng]);
    }
  }
}

i18n
  .use(initReactI18next) // passes i18n down to react-i18next
  .init({
    resources,
    lng: getInitialLanguage(),
    interpolation: {
      escapeValue: false, // react already safes from xss
    },
    fallbackLng: 'en',
    preload: languages,
    ns: ['translation'],
    defaultNS: 'translation',
    saveMissing: true,
    missingKeyHandler: (lng, _ns, key) => {
      const foundLng = Array.isArray(lng) ? lng[0] : lng;
      logMissingKey(foundLng, key);
    },
  });

export function useSafeTranslation(): {
  t: i18nTranslator;
  i18n: typeof i18n;
  ready: boolean;
} {
  const { t, ...rest } = useTranslation();
  return {
    t,
    ...rest,
  };
}

export {
  ADMIN_NAME_SIDECAR_LANGUAGES,
  hasAdminNameSidecar,
} from 'context/adminNameTranslationStateSlice';

export function isEnglishLanguageSelected(lang: typeof i18n): boolean {
  return lang.resolvedLanguage === 'en';
}

/** date-fns locales keyed by registered name (see `toDatePickerLocale`). */
export const locales: Record<string, (typeof datePickerLocales)['en']> =
  datePickerLocales;

export default i18n;
