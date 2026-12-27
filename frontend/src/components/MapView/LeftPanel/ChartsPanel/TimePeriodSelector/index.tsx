import { DateRangeRounded } from '@mui/icons-material';
import { Box, Input, InputAdornment, Typography } from '@mui/material';
import { datePickerPopperProps } from 'components/Common/datePickerPopperProps';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import React, { memo, RefObject, useRef } from 'react';
import DatePicker from 'react-datepicker';
import {
  pickerDateToUtcNoon,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';

import {
  timePeriodDatePickerContainerSx,
  timePeriodTextLabelSx,
  timePeriodWrapperLabelSx,
  timePeriodWrapperSx,
} from '../chartsPanelStyles';

const TimePeriodSelector = memo(
  ({
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    title,
    startLabel,
    endLabel,
    wrapperStyle,
  }: TimePeriodSelectorProps) => {
    const { t } = useSafeTranslation();
    const datePickerLocale = useDatePickerLocale();
    const startPickerRef = useRef<DatePicker>(null);
    const endPickerRef = useRef<DatePicker>(null);
    const today = utcTimestampToPickerDate(Date.now());

    // The calendar shows local days. Store 12:00 UTC on the picked day, so
    // that chart requests, which use the UTC day, ask for the day picked.
    const handleStartDateChange = (date: Date | null) =>
      setStartDate(date ? pickerDateToUtcNoon(date).getTime() : startDate);
    const handleEndDateChange = (date: Date | null) =>
      setEndDate(date ? pickerDateToUtcNoon(date).getTime() : endDate);

    // Built-in Today selects the local day. Select today's UTC day.
    const selectToday = (
      onChange: (date: Date) => void,
      pickerRef: RefObject<DatePicker | null>,
    ) => {
      onChange(utcTimestampToPickerDate(Date.now()));
      pickerRef.current?.setOpen(false);
    };

    return (
      <Box sx={timePeriodWrapperSx} style={wrapperStyle}>
        {title && (
          <Typography sx={timePeriodWrapperLabelSx} variant="body2">
            {title}
          </Typography>
        )}
        <Box sx={timePeriodDatePickerContainerSx}>
          <Box sx={{ p: 2 }} style={{ borderBottom: '1px solid #858585' }}>
            <Typography sx={timePeriodTextLabelSx} variant="body2">
              {`${t(startLabel)}: `}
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
              customInput={
                <Input
                  sx={timePeriodTextLabelSx}
                  disableUnderline
                  endAdornment={
                    <InputAdornment position="end">
                      <DateRangeRounded />
                    </InputAdornment>
                  }
                />
              }
              {...datePickerPopperProps}
            >
              <DatePickerTodayButton
                onClick={() =>
                  selectToday(handleStartDateChange, startPickerRef)
                }
              />
            </DatePicker>
          </Box>

          <Box sx={{ p: 2 }} style={{ borderBottom: '1px solid #858585' }}>
            <Typography sx={timePeriodTextLabelSx} variant="body2">
              {`${t(endLabel)}: `}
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
              customInput={
                <Input
                  sx={timePeriodTextLabelSx}
                  disableUnderline
                  endAdornment={
                    <InputAdornment position="end">
                      <DateRangeRounded />
                    </InputAdornment>
                  }
                />
              }
              {...datePickerPopperProps}
            >
              <DatePickerTodayButton
                onClick={() => selectToday(handleEndDateChange, endPickerRef)}
              />
            </DatePicker>
          </Box>
        </Box>
      </Box>
    );
  },
);

interface TimePeriodSelectorProps {
  startDate: number | null;
  setStartDate: any;
  endDate: number | null;
  setEndDate: any;
  title: string | null;
  startLabel: string;
  endLabel: string;
  wrapperStyle?: React.CSSProperties;
}

export default TimePeriodSelector;
