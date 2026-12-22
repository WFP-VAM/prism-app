import { Box, Input, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { datePickerPopperProps } from 'components/Common/datePickerPopperProps';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import { RefObject, useMemo, useRef } from 'react';
import DatePicker from 'react-datepicker';
import {
  earliestPickerDate,
  latestSelectableDate,
  pickerDateToUtcNoon,
  pickerDayFilter,
  todayOrLatestPickerDate,
  utcTimestampToPickerDate,
} from 'utils/date-utils';

import {
  analysisPanelParamTextSx,
  colorBlackSx,
  formContainerSx,
} from '../formComponentStyles';

const dateRangePickerSx = {
  display: 'inline-block',
  marginRight: '15px',
  marginTop: '15px',
  minWidth: '125px',
  width: '100px',
} satisfies SxProps<Theme>;

interface DateRangeSelectorProps {
  startDate: number | null;
  endDate: number | null;
  onStartDateChange: (date: number | null) => void;
  onEndDateChange: (date: number | null) => void;
  availableDates?: Date[];
  disabled?: boolean;
}

function DateRangeSelector({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  availableDates = [],
  disabled = false,
}: DateRangeSelectorProps) {
  const { t } = useSafeTranslation();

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

  // The cell's local day is the UTC day. Store 12:00 UTC, not local midnight.
  const handleStartDateChange = (date: Date | null) => {
    onStartDateChange(date ? pickerDateToUtcNoon(date).getTime() : startDate);
  };

  const handleEndDateChange = (date: Date | null) => {
    onEndDateChange(date ? pickerDateToUtcNoon(date).getTime() : endDate);
  };

  const startPickerRef = useRef<DatePicker>(null);
  const endPickerRef = useRef<DatePicker>(null);

  // Built-in Today selects the local day, and does nothing when that day has
  // no data. Select today's UTC day, or the latest available date before it.
  const todayButton = (
    onChange: (date: Date) => void,
    pickerRef: RefObject<DatePicker | null>,
  ) => (
    <DatePickerTodayButton
      onClick={() => {
        const date = todayOrLatestPickerDate(pickerDates);
        if (date) {
          onChange(date);
        }
        pickerRef.current?.setOpen(false);
      }}
    />
  );

  return (
    <Box sx={formContainerSx()}>
      <Typography sx={colorBlackSx} variant="body2">
        {t('Date Range')}
      </Typography>
      <Box sx={dateRangePickerSx}>
        <Typography sx={colorBlackSx} variant="body2">
          {t('Start')}
        </Typography>
        <DatePicker
          ref={startPickerRef}
          selected={startDate ? utcTimestampToPickerDate(startDate) : null}
          onChange={handleStartDateChange}
          minDate={minDate}
          maxDate={maxDate}
          peekNextMonth
          showMonthDropdown
          showYearDropdown
          dropdownMode="select"
          disabled={disabled}
          customInput={<Input sx={analysisPanelParamTextSx} />}
          {...datePickerPopperProps}
          filterDate={filterDate}
        >
          {todayButton(handleStartDateChange, startPickerRef)}
        </DatePicker>
      </Box>
      <Box sx={dateRangePickerSx}>
        <Typography sx={colorBlackSx} variant="body2">
          {t('End')}
        </Typography>
        <DatePicker
          ref={endPickerRef}
          selected={endDate ? utcTimestampToPickerDate(endDate) : null}
          onChange={handleEndDateChange}
          minDate={minDate}
          maxDate={maxDate}
          peekNextMonth
          showMonthDropdown
          showYearDropdown
          dropdownMode="select"
          disabled={disabled}
          customInput={<Input sx={analysisPanelParamTextSx} />}
          {...datePickerPopperProps}
          filterDate={filterDate}
        >
          {todayButton(handleEndDateChange, endPickerRef)}
        </DatePicker>
      </Box>
    </Box>
  );
}

export default DateRangeSelector;
