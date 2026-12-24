# Agent instructions — PRISM frontend

## Dates and locales

Full rules: "Dates and locales" in the repo root `README.md`. In short:

- **Display dates** (titles, footers, legends, subtitles, tooltips, panels): `07-Nov-1992` via `getFormattedDate(date, DateFormat.DayFirstHyphenMonthName, dateLocale)`. Never use numeric display dates like `11/07/1992`; they're ambiguous between regions.
- **Chart labels:** `formatChartDateLabel` (+ `chartLabelsShareYear` for axis ticks). Keep chart data as ISO strings.
- **Data, URLs, API params, filenames:** ISO via `getFormattedDate(date, 'default')` or `'snake'`.
- **Locale source:** `useDateLocale()` in components, `getCurrentDateLocale()` elsewhere (`src/utils/dateLocale.ts`). Do not use `t('date_locale')`, `toLocale*String()` with `'default'`/`undefined`/`'en-US'`, or `navigator.language` for dates.
- **Timezone:** format layer dates in UTC (`timeZone: 'UTC'`). Date pickers work on UTC days: convert with `utcTimestampToPickerDate` going in and `pickerDateToUtcNoon` coming out, rather than reading local date parts.
- **Date pickers:** `locale={useDatePickerLocale()}`. A picker's displayed value uses `dateFormat="PP"` (short month, locale order, e.g. `Apr 22, 2024` or `22 Apr 2024`); this and the map timeline's hover label are the only display dates that are not `DD-MMM-YYYY`. For typed numeric input, `dateFormat={getNumericDateInputFormat(dateLocale)}` and `placeholderText={getNumericDatePlaceholder(dateLocale)}`; never hard-code the pattern.
- **Exports:** export URLs must carry `language`, `dateLocale` (`EXPORT_DATE_LOCALE_PARAM`) and `timeZone` (`EXPORT_TIME_ZONE_PARAM`).
- **Locales the browser lacks:** Chrome's `Intl` has no Khmer (`km`) or Mongolian (`mn`). The helpers above fall back to the date-fns locale for those, so go through them rather than calling `Intl`/`toLocale*String()` directly. Node's ICU does have both, so tests must mock `Intl.DateTimeFormat.supportedLocalesOf` to see what Chrome users see (see `dateLocale.test.ts`).

When fixing a date bug, search for other places using the same pattern (`toLocale`, `formatInUTC(..., 'MM/dd')`, hard-coded patterns) and fix them consistently. Add tests to `src/utils/dateLocale.test.ts`.
