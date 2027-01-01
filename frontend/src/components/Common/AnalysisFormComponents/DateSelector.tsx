import { DateRangeRounded } from '@mui/icons-material';
import { Box, Input, InputAdornment, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { datePickerPopperProps } from 'components/Common/datePickerPopperProps';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import { useMemo, useRef } from 'react';
import DatePicker from 'react-datepicker';
import {
  earliestPickerDate,
  latestSelectableDate,
  pickerDateToUtcNoon,
  pickerDayFilter,
  todayOrLatestPickerDate,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';

import { analysisPanelParamTextSx, colorBlackSx } from '../formComponentStyles';

const datePickerContainerSx = {
  marginLeft: '10px',
  marginBottom: '30px',
  width: 'auto',
  color: 'black',
  display: 'flex',
  flexDirection: 'row',
  alignItems: 'center',
} satisfies SxProps<Theme>;

interface DateSelectorProps {
  selectedDate: number | null;
  onDateChange: (date: number | null) => void;
  availableDates?: Date[];
  label?: string;
  disabled?: boolean;
}

function DateSelector({
  selectedDate,
  onDateChange,
  availableDates = [],
  label,
  disabled = false,
}: DateSelectorProps) {
  const { t } = useSafeTranslation();
  const datePickerLocale = useDatePickerLocale();

  // Available dates are 12:00 UTC, which is already the next local day at
  // UTC+12 and beyond. The picker shows local days, so give it local dates
  // with the same year, month and day as in UTC.
  const pickerDates = useMemo(
    () => availableDates.map(d => utcTimestampToPickerDate(d.getTime())),
    [availableDates],
  );
  const maxDate = utcTimestampToPickerDate(
    latestSelectableDate(availableDates).getTime(),
  );
  // includeDates scans every date for each calendar cell, which is slow for
  // long daily series. minDate keeps it from paging back past the first date.
  const filterDate = useMemo(() => pickerDayFilter(pickerDates), [pickerDates]);
  const minDate = useMemo(() => earliestPickerDate(pickerDates), [pickerDates]);

  const handleDateChange = (date: Date | null) => {
    // The cell's local day is the UTC day. Store 12:00 UTC, not local midnight.
    onDateChange(date ? pickerDateToUtcNoon(date).getTime() : selectedDate);
  };

  const datePickerRef = useRef<DatePicker>(null);

  // Built-in Today selects the local day, and does nothing when that day has
  // no data. Select today's UTC day, or the latest available date before it.
  const handleTodayClick = () => {
    const date = todayOrLatestPickerDate(pickerDates);
    if (date) {
      handleDateChange(date);
    }
    datePickerRef.current?.setOpen(false);
  };

  return (
    <Box sx={datePickerContainerSx}>
      <Typography sx={colorBlackSx} variant="body2">
        {`${label || t('Date')}: `}
      </Typography>
      <DatePicker
        ref={datePickerRef}
        locale={datePickerLocale}
        dateFormat="PP"
        selected={selectedDate ? utcTimestampToPickerDate(selectedDate) : null}
        onChange={handleDateChange}
        minDate={minDate}
        maxDate={maxDate}
        peekNextMonth
        showMonthDropdown
        showYearDropdown
        dropdownMode="select"
        disabled={disabled}
        customInput={
          <Input
            sx={analysisPanelParamTextSx}
            disableUnderline
            disabled={disabled}
            endAdornment={
              <InputAdornment position="end">
                <DateRangeRounded />
              </InputAdornment>
            }
          />
        }
        {...datePickerPopperProps}
        filterDate={filterDate}
      >
        <DatePickerTodayButton onClick={handleTodayClick} />
      </DatePicker>
    </Box>
  );
}

export default DateSelector;
