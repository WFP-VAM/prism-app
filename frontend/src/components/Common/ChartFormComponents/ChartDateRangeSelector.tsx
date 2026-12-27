import { Box, Input, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { datePickerPopperProps } from 'components/Common/datePickerPopperProps';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import { RefObject, useEffect, useRef, useState } from 'react';
import DatePicker from 'react-datepicker';
import {
  pickerDateToUtcNoon,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';

import {
  chartPanelParamTextSx,
  colorBlackSx,
  formContainerSx,
} from '../formComponentStyles';

const containerSx = formContainerSx(20);

const labelSx = {
  ...colorBlackSx,
  marginBottom: '8px',
  fontWeight: 600,
} satisfies SxProps<Theme>;

const fieldLabelSx = {
  ...colorBlackSx,
  marginBottom: '8px',
  fontSize: '0.875rem',
} satisfies SxProps<Theme>;

const dateFieldsRowSx = {
  display: 'flex',
  gap: '16px',
  width: '100%',
} satisfies SxProps<Theme>;

const dateFieldSx = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
} satisfies SxProps<Theme>;

const errorTextSx = {
  color: '#d32f2f',
  marginTop: '8px',
  fontSize: '0.75rem',
} satisfies SxProps<Theme>;

interface ChartDateRangeSelectorProps {
  startDate: number | null;
  endDate: number | null;
  onStartDateChange: (date: number | null) => void;
  onEndDateChange: (date: number | null) => void;
  disabled?: boolean;
  stacked?: boolean;
  hideLabel?: boolean;
}

function ChartDateRangeSelector({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  disabled = false,
  stacked = false,
  hideLabel = false,
}: ChartDateRangeSelectorProps) {
  const { t } = useSafeTranslation();
  const datePickerLocale = useDatePickerLocale();
  const [dateError, setDateError] = useState<string | null>(null);

  // Validate date range whenever dates change
  useEffect(() => {
    if (startDate && endDate) {
      if (endDate <= startDate) {
        setDateError(t('End date must be after start date'));
      } else {
        setDateError(null);
      }
    } else {
      setDateError(null);
    }
  }, [startDate, endDate, t]);

  // The calendar shows local days. Store 12:00 UTC on the picked day, so that
  // chart requests, which use the UTC day, ask for the day that was picked.
  const handleStartDateChange = (date: Date | null) => {
    onStartDateChange(date ? pickerDateToUtcNoon(date).getTime() : startDate);
  };

  const handleEndDateChange = (date: Date | null) => {
    onEndDateChange(date ? pickerDateToUtcNoon(date).getTime() : endDate);
  };

  const startPickerRef = useRef<DatePicker>(null);
  const endPickerRef = useRef<DatePicker>(null);
  const today = utcTimestampToPickerDate(Date.now());

  // Built-in Today selects the local day. Select today's UTC day.
  const selectToday = (
    onChange: (date: Date) => void,
    pickerRef: RefObject<DatePicker | null>,
  ) => {
    onChange(utcTimestampToPickerDate(Date.now()));
    pickerRef.current?.setOpen(false);
  };

  return (
    <Box sx={containerSx}>
      {!hideLabel && (
        <Typography sx={labelSx} variant="body2">
          {t('Date Range')}
        </Typography>
      )}
      <Box
        sx={dateFieldsRowSx}
        style={{ flexDirection: stacked ? 'column' : 'row' }}
      >
        <Box sx={dateFieldSx}>
          <Typography sx={fieldLabelSx} variant="body2">
            {t('Start')}
          </Typography>
          <DatePicker
            locale={datePickerLocale}
            dateFormat="PP"
            ref={startPickerRef}
            selected={startDate ? utcTimestampToPickerDate(startDate) : null}
            onChange={handleStartDateChange}
            maxDate={today}
            peekNextMonth
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            disabled={disabled}
            customInput={<Input sx={chartPanelParamTextSx} />}
            {...datePickerPopperProps}
          >
            <DatePickerTodayButton
              onClick={() => selectToday(handleStartDateChange, startPickerRef)}
            />
          </DatePicker>
        </Box>
        <Box sx={dateFieldSx}>
          <Typography sx={fieldLabelSx} variant="body2">
            {t('End')}
          </Typography>
          <DatePicker
            locale={datePickerLocale}
            dateFormat="PP"
            ref={endPickerRef}
            selected={endDate ? utcTimestampToPickerDate(endDate) : null}
            onChange={handleEndDateChange}
            maxDate={today}
            peekNextMonth
            showMonthDropdown
            showYearDropdown
            dropdownMode="select"
            disabled={disabled}
            customInput={<Input sx={chartPanelParamTextSx} />}
            {...datePickerPopperProps}
          >
            <DatePickerTodayButton
              onClick={() => selectToday(handleEndDateChange, endPickerRef)}
            />
          </DatePicker>
        </Box>
      </Box>
      {dateError && (
        <Typography sx={errorTextSx} variant="caption">
          {dateError}
        </Typography>
      )}
    </Box>
  );
}

export default ChartDateRangeSelector;
