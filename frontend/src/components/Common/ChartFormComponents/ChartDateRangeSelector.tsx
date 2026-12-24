import { Input, makeStyles, Typography } from '@material-ui/core';
import DatePickerTodayButton from 'components/Common/DatePickerTodayButton';
import { useSafeTranslation } from 'i18n';
import { RefObject, useEffect, useRef, useState } from 'react';
import DatePicker from 'react-datepicker';
import {
  pickerDateToUtcNoon,
  utcTimestampToPickerDate,
} from 'utils/date-utils';
import { useDatePickerLocale } from 'utils/dateLocale';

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
  const classes = useStyles();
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
    <div className={classes.container}>
      {!hideLabel && (
        <Typography className={classes.label} variant="body2">
          {t('Date Range')}
        </Typography>
      )}
      <div
        className={classes.dateFieldsRow}
        style={{ flexDirection: stacked ? 'column' : 'row' }}
      >
        <div className={classes.dateField}>
          <Typography className={classes.fieldLabel} variant="body2">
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
            customInput={<Input className={classes.chartPanelParamText} />}
            popperClassName={classes.calendarPopper}
          >
            <DatePickerTodayButton
              onClick={() => selectToday(handleStartDateChange, startPickerRef)}
            />
          </DatePicker>
        </div>
        <div className={classes.dateField}>
          <Typography className={classes.fieldLabel} variant="body2">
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
            customInput={<Input className={classes.chartPanelParamText} />}
            popperClassName={classes.calendarPopper}
          >
            <DatePickerTodayButton
              onClick={() => selectToday(handleEndDateChange, endPickerRef)}
            />
          </DatePicker>
        </div>
      </div>
      {dateError && (
        <Typography className={classes.errorText} variant="caption">
          {dateError}
        </Typography>
      )}
    </div>
  );
}

const useStyles = makeStyles(() => ({
  container: {
    display: 'flex',
    flexDirection: 'column',
    marginBottom: 20,
    marginLeft: 10,
    width: '90%',
    color: 'black',
  },
  label: {
    color: 'black',
    marginBottom: 8,
    fontWeight: 600,
  },
  fieldLabel: {
    color: 'black',
    marginBottom: 8,
    fontSize: '0.875rem',
  },
  dateFieldsRow: {
    display: 'flex',
    gap: '16px',
    width: '100%',
  },
  dateField: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
  chartPanelParamText: {
    width: '100%',
    color: 'black',
    '&.MuiInput-underline:before': {
      borderBottomColor: 'rgba(0, 0, 0, 0.42)',
    },
    '&.MuiInput-underline:hover:before': {
      borderBottomColor: 'rgba(0, 0, 0, 0.87)',
    },
  },
  calendarPopper: {
    zIndex: 3,
  },
  errorText: {
    color: '#d32f2f',
    marginTop: 8,
    fontSize: '0.75rem',
  },
}));

export default ChartDateRangeSelector;
