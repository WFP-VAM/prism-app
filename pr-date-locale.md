### Description

This fixes #2112 .

<!-- what this does -->

# Consistent, locale-aware date formatting

## Problem
Dates were formatted inconsistently across the app. Some used the PRISM language's `date_locale`, some the browser locale, and some a hard-coded `en-US` or a fixed pattern (`MM/dd/yy`, `dd/MM/yyyy`, ISO). English always meant US order, so batch-exported maps could mix formats in the title, footer and legend, and the result also depended on the locale of the machine rendering the export.

## Approach
**One display format.** Display dates use `DD-MMM-YYYY` (`07-Nov-1992`), with month names in the user's language. Numeric display dates such as `11/07/1992` are avoided, because they read as 7 Nov in en-US but 11 July in en-GB. Numeric dates remain only in date picker inputs, where users type them. Data, URLs and filenames stay ISO.

**One locale source.** New helper `utils/dateLocale.ts` decides which locale to use:
- **English:** the browser's English variant (`en-GB`, `en-AU`, …), or `en-GB` if the browser has none.
- **Other languages:** the translation's `date_locale`. If a language has none of its own, its language code.
- **Export pages:** a `?dateLocale=` query parameter overrides the above, so batch and scheduled exports use the requesting user's locale rather than the renderer's.

APIs: `useDateLocale()` (hook), `getCurrentDateLocale()` (outside React), `useDatePickerLocale()`, `getNumericDateInputFormat()` / `getNumericDatePlaceholder()` (picker inputs). `getFormattedDate(..., 'default')` now resolves to this shared locale instead of the browser locale or `en-US`.

## Changes
- **Map export / print:** the title `{date}` and `{date_coverage}` placeholders, footer dates and coverage text use `DD-MMM-YYYY`. Batch export URLs, schedule options and the stored schedule URL template carry `dateLocale`.
- **Legend:** coverage dates use `DD-MMM-YYYY`, matching the export title and footer.
- **Charts:**
  - ISO date labels are formatted for display; the underlying data stays ISO (sorting, CSV export).
  - Tooltips show `DD-MMM-YYYY`. Axis ticks show `DD-MMM` when all labels fall in one year, otherwise `DD-MMM-YYYY`.
  - The charts panel period titles and dashboard chart subtitles use `DD-MMM-YYYY`.
- **Dashboards:** map, table and chart block subtitles use `DD-MMM-YYYY` with the shared locale.
- **Date pickers:**
  - Registered the date-fns English variants (`en-GB`, `en-AU`, `en-CA`, `en-IE`, `en-IN`, `en-NZ`, `en-ZA`) and switched all pickers to `useDatePickerLocale()`.
  - Locales without a date-fns locale (e.g. `en-SG`, `ar`, `so`) map to `en-GB` or `en-US` by their day/month order, instead of always `en` (US).
  - The print and batch picker takes its typed-input pattern and its placeholder from one source (`getNumericDateInputFormat`), so they always agree. Previously the hard-coded pattern was `dd/MM/yyyy`; it now follows the locale.
- **Map timeline:**
  - Uses the shared locale.
  - Hover labels follow the locale's order (`PP`) instead of a fixed `MMM dd yyyy`.
  - **Bug fix:** the year marker only appeared when the month label contained `'Jan'`, so non-English languages never showed it.
- **AA flood and storm:** the timeline tooltips (were `MM/dd/yy`), flood station-list date (was `DD-MM-YYYY`), storm report date (was `MM/DD/YYYY`) and storm dropdown dates (were ISO) use `DD-MMM-YYYY`.
- **AA drought panel:** the "Summary / Forecast data as of" dates use the shared locale.
- **Analysis layer:** the "Date analyzed" tooltip uses the shared locale.
- **UTC fixes:** the `'locale'` and `'monthDay'` formats now format in UTC, so users west of UTC no longer see the previous day.
- **Docs:** a "Dates and locales" section in the README, plus `frontend/AGENTS.md` (and `frontend/CLAUDE.md`, which imports it) so coding agents follow the same rules.

## Behaviour changes to note
- **Display dates:** previously `30-Jun-1999`, ISO or numeric depending on the screen; now `30-Jun-1999` everywhere.
- **Print and batch picker:** US English users now see and type `MM/dd/yyyy` instead of `dd/MM/yyyy`. Other locales get their own order.
- **Existing schedules:** they keep working without changes. Their maps show `DD-MMM-YYYY` dates with month names in the schedule's saved language. They don't need `dateLocale`, since the display format no longer depends on region.

## Testing
- **New tests:** `utils/dateLocale.test.ts` covers:
  - locale resolution
  - picker-locale mapping (including `en-SG`, `en-PH`, `ar`, `so`)
  - picker input pattern and placeholder agreement
  - chart labels and the shared-year check
  - the `'default'` resolution

  A `TimelineLabel` test covers the non-English year marker.
- **Existing suite:** passes, except the `ImportDashboardView` snapshot test, which already fails on `master`.

## Not in this PR
- AA flood station chart axis labels (`DD-MM`) and storm-layer time formats (UTC vs local, 12- vs 24-hour still to be decided).
- AA drought chart month names (hard-coded `en-US`).
- Locale data: Myanmar's `date_locale` is `km`, and Arabic and Somali have no registered date-picker locale (pickers fall back to English month names).
- Printed analysis maps: the footer still shows the selected date rather than the analysis coverage start (needs a design decision).

## How to test the feature:

- [ ] **Display format:** in English, check the print preview (title with `{date}` / `{date_coverage}`, footer, legend), dashboard subtitles, chart tooltips and the AA flood/storm tooltips and panels. All should show `30-Jun-1999` style dates.
- [ ] **Language switching:** switch the PRISM language (e.g. to French). The same dates should switch month names (e.g. `30-juin-1999`), and the year should appear on the timeline axis in January.
- [ ] **Date picker (locale order):** set the locale in Chrome DevTools → Sensors → Location to `en-SG` and reload. The print/batch picker placeholder should read `dd/mm/yyyy`; typing `07/06/2025` (a date the layer has data for) should select 7 June. With `en-US`, the placeholder reads `mm/dd/yyyy` and `06/07/2025` selects 7 June. The main date selector and timeline hover labels should follow the same order.
- [ ] **Batch export:** run a batch export with `{date}` in the title. Export URLs should include `&dateLocale=…`, and every map's dates should match the print preview.
- [ ] **UTC dates:** with your OS timezone set west of UTC (e.g. America/New_York), check the analysis "Date analyzed" tooltip, the AA drought "data as of" dates and the timeline hover labels. Each should show the same calendar day as the selected date.

## Checklist - did you ...

<!-- If any of the following items aren't relevant to your contribution,
     please still tick them so we know you've gone through the checklist. -->

Test your changes with

- [ ] `REACT_APP_COUNTRY=rbd yarn start`
- [ ] `REACT_APP_COUNTRY=cambodia yarn start`
- [ ] `REACT_APP_COUNTRY=mozambique yarn start`
- [ ] Add / update necessary tests?
- [ ] Add / update outdated documentation?

## Screenshot/video of feature:
