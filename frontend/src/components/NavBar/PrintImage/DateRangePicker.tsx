import { Box, Typography } from '@mui/material';
import { datePickerPopperProps } from 'components/Common/datePickerPopperProps';
import { WMSLayerProps } from 'config/types';
import { LayerDefinitions } from 'config/utils';
import { availableDatesSelector } from 'context/serverStateSlice';
import { useContext, useMemo } from 'react';
import DatePicker from 'react-datepicker';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import {
  pickerDateToUtcNoon,
  pickerDayFilter,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import {
  getNumericDateInputFormat,
  getNumericDatePlaceholder,
  useDateLocale,
  useDatePickerLocale,
} from 'utils/dateLocale';
import { getPossibleDatesForLayer } from 'utils/server-utils';

import PrintConfigContext from './printConfig.context';

function DateRangePicker() {
  const { t } = useTranslation();
  const datePickerLocale = useDatePickerLocale();
  const dateLocale = useDateLocale();
  // Input format and placeholder share one source so they can't disagree.
  const dateInputFormat = getNumericDateInputFormat(dateLocale);
  const datePlaceholder = getNumericDatePlaceholder(dateLocale);
  const { printConfig } = useContext(PrintConfigContext);
  const availableDates = useSelector(availableDatesSelector);

  const selectedLayer = useMemo(() => {
    if (!printConfig?.selectedLayerId) {
      return null;
    }
    const layer = LayerDefinitions[printConfig.selectedLayerId];
    return layer?.type === 'wms' ? (layer as WMSLayerProps) : null;
  }, [printConfig?.selectedLayerId]);

  const layerDates = useMemo(() => {
    if (!selectedLayer) {
      return [];
    }
    const dateItems = getPossibleDatesForLayer(selectedLayer, availableDates);
    return [...new Set(dateItems.map(item => item.displayDate))].sort(
      (a, b) => a - b,
    );
  }, [selectedLayer, availableDates]);

  // Layer dates are 12:00 UTC, which is already the next local day at UTC+12
  // and beyond. The calendar shows and compares local days, so give it local
  // dates with the UTC year, month and day.
  const pickerDates = useMemo(
    () => layerDates.map(utcTimestampToPickerDate),
    [layerDates],
  );

  // includeDates scans every date for each calendar cell, which is slow for
  // long daily series.
  const filterDate = useMemo(() => pickerDayFilter(pickerDates), [pickerDates]);

  const minDate = pickerDates[0];
  const maxDate = pickerDates[pickerDates.length - 1];

  if (!printConfig) {
    return null;
  }

  const { dateRange, setDateRange } = printConfig;
  const { startDate, endDate } = dateRange;

  // Store 12:00 UTC on the picked day, like layer dates.
  const toTimestamp = (date: Date | null) =>
    date ? pickerDateToUtcNoon(date).getTime() : null;

  const handleStartDateChange = (date: Date | null) => {
    setDateRange(prev => ({ ...prev, startDate: toTimestamp(date) }));
  };

  const handleEndDateChange = (date: Date | null) => {
    setDateRange(prev => ({ ...prev, endDate: toTimestamp(date) }));
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        sx={theme => ({
          display: 'flex',
          flexDirection: 'row',
          gap: theme.spacing(2),
        })}
      >
        <Box
          sx={{
            flex: '1 0 0',
            display: 'flex',
            flexDirection: 'column',
            '& > div': {
              width: '100%',
            },
            '& input': {
              width: '100%',
              boxSizing: 'border-box',
            },
          }}
        >
          <Typography
            variant="body1"
            sx={theme => ({
              marginBottom: theme.spacing(0.5),
            })}
          >
            {t('Start date')}
          </Typography>
          <DatePicker
            locale={datePickerLocale}
            dateFormat={dateInputFormat}
            selected={startDate ? utcTimestampToPickerDate(startDate) : null}
            onChange={handleStartDateChange}
            maxDate={endDate ? utcTimestampToPickerDate(endDate) : maxDate}
            filterDate={filterDate}
            // Open on the latest data, not today, until a date is selected.
            openToDate={startDate ? undefined : maxDate}
            peekNextMonth
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            placeholderText={datePlaceholder}
            showPopperArrow={false}
            {...datePickerPopperProps}
          />
        </Box>

        <Box
          sx={{
            flex: '1 0 0',
            display: 'flex',
            flexDirection: 'column',
            '& > div': {
              width: '100%',
            },
            '& input': {
              width: '100%',
              boxSizing: 'border-box',
            },
          }}
        >
          <Typography
            variant="body1"
            sx={theme => ({
              marginBottom: theme.spacing(0.5),
            })}
          >
            {t('End date')}
          </Typography>
          <DatePicker
            locale={datePickerLocale}
            dateFormat={dateInputFormat}
            selected={endDate ? utcTimestampToPickerDate(endDate) : null}
            onChange={handleEndDateChange}
            minDate={startDate ? utcTimestampToPickerDate(startDate) : minDate}
            filterDate={filterDate}
            openToDate={endDate ? undefined : maxDate}
            peekNextMonth
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            placeholderText={datePlaceholder}
            showPopperArrow={false}
            {...datePickerPopperProps}
          />
        </Box>
      </Box>
    </Box>
  );
}

export default DateRangePicker;
