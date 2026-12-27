import {
  Box,
  createStyles,
  Input,
  InputAdornment,
  makeStyles,
  Typography,
} from '@material-ui/core';
import { DateRangeRounded } from '@material-ui/icons';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import React, { memo, RefObject, useRef } from 'react';
import DatePicker from 'react-datepicker';
import {
  pickerDateToUtcNoon,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';

const useStyles = makeStyles(() =>
  createStyles({
    calendarPopper: {
      zIndex: 3,
    },
    datePickerContainer: {
      marginTop: 5,
      width: 'auto',
      color: 'black',
      display: 'flex',
      minWidth: 300,
      justifyContent: 'space-between',
    },
    textLabel: {
      color: 'black',
    },
    wrapper: {
      marginTop: 20,
      paddingLeft: 20,
      paddingRight: 20,
    },
    wrapperLabel: {
      color: 'black',
      fontWeight: 'bold',
    },
  }),
);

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
    const styles = useStyles();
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
      <Box className={styles.wrapper} style={wrapperStyle}>
        {title && (
          <Typography className={styles.wrapperLabel} variant="body2">
            {title}
          </Typography>
        )}
        <Box className={styles.datePickerContainer}>
          <Box p={2} style={{ borderBottom: '1px solid #858585' }}>
            <Typography className={styles.textLabel} variant="body2">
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
                  className={styles.textLabel}
                  disableUnderline
                  endAdornment={
                    <InputAdornment position="end">
                      <DateRangeRounded />
                    </InputAdornment>
                  }
                />
              }
              popperClassName={styles.calendarPopper}
            >
              <DatePickerTodayButton
                onClick={() =>
                  selectToday(handleStartDateChange, startPickerRef)
                }
              />
            </DatePicker>
          </Box>

          <Box p={2} style={{ borderBottom: '1px solid #858585' }}>
            <Typography className={styles.textLabel} variant="body2">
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
                  className={styles.textLabel}
                  disableUnderline
                  endAdornment={
                    <InputAdornment position="end">
                      <DateRangeRounded />
                    </InputAdornment>
                  }
                />
              }
              popperClassName={styles.calendarPopper}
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
