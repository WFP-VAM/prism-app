# Agent instructions — PRISM frontend

## Dates and locales

Full rules: "Dates and locales" in the repo root `README.md`. In short:

- **Display dates** (titles, footers, legends, subtitles, tooltips, panels): `07-Nov-1992` via `getFormattedDate(date, DateFormat.DayFirstHyphenMonthName, dateLocale)`. Never use numeric display dates like `11/07/1992`; they're ambiguous between regions.
- **Chart labels:** `formatChartDateLabel` (+ `chartLabelsShareYear` for axis ticks). Keep chart data as ISO strings.
- **Data, URLs, API params, filenames:** ISO via `getFormattedDate(date, 'default')` or `'snake'`.
- **Locale source:** `useDateLocale()` in components, `getCurrentDateLocale()` elsewhere (`src/utils/dateLocale.ts`). Do not use `t('date_locale')`, `toLocale*String()` with `'default'`/`undefined`/`'en-US'`, or `navigator.language` for dates.
- **Timezone:** format layer dates in UTC (`timeZone: 'UTC'`). Exception: dates picked in `react-datepicker` are local midnight; use local date parts for those.
- **Date pickers:** `locale={useDatePickerLocale()}`. For typed numeric input, `dateFormat={getNumericDateInputFormat(dateLocale)}` and `placeholderText={getNumericDatePlaceholder(dateLocale)}`; never hard-code the pattern.
- **Exports:** export URLs must carry both `language` and `dateLocale` (`EXPORT_DATE_LOCALE_PARAM`).

When fixing a date bug, search for other places using the same pattern (`toLocale`, `formatInUTC(..., 'MM/dd')`, hard-coded patterns) and fix them consistently. Add tests to `src/utils/dateLocale.test.ts`.
