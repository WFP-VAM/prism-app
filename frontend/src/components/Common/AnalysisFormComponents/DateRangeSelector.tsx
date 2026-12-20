import { Input, makeStyles, Typography } from '@material-ui/core';
import { useSafeTranslation } from 'i18n';
import { useMemo } from 'react';
import DatePicker from 'react-datepicker';
import {
  latestSelectableDate,
  pickerDateToUtcNoon,
  utcTimestampToPickerDate,
} from 'utils/date-utils';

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
  const classes = useStyles();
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

  // The cell's local day is the UTC day. Store 12:00 UTC, not local midnight.
  const handleStartDateChange = (date: Date | null) => {
    onStartDateChange(date ? pickerDateToUtcNoon(date).getTime() : startDate);
  };

  const handleEndDateChange = (date: Date | null) => {
    onEndDateChange(date ? pickerDateToUtcNoon(date).getTime() : endDate);
  };

  // Built-in Today selects the local day. The calendar shows UTC days.
  const todayButton = (onClick: (date: Date) => void) => (
    <button
      type="button"
      className="react-datepicker__today-button"
      onClick={() => onClick(utcTimestampToPickerDate(Date.now()))}
    >
      {t('Today')}
    </button>
  );

  return (
    <div className={classes.container}>
      <Typography className={classes.colorBlack} variant="body2">
        {t('Date Range')}
      </Typography>
      <div className={classes.dateRangePicker}>
        <Typography className={classes.colorBlack} variant="body2">
          {t('Start')}
        </Typography>
        <DatePicker
          selected={startDate ? utcTimestampToPickerDate(startDate) : null}
          onChange={handleStartDateChange}
          maxDate={maxDate}
          peekNextMonth
          showMonthDropdown
          showYearDropdown
          dropdownMode="select"
          disabled={disabled}
          customInput={<Input className={classes.analysisPanelParamText} />}
          popperClassName={classes.calendarPopper}
          includeDates={pickerDates}
        >
          {todayButton(handleStartDateChange)}
        </DatePicker>
      </div>
      <div className={classes.dateRangePicker}>
        <Typography className={classes.colorBlack} variant="body2">
          {t('End')}
        </Typography>
        <DatePicker
          selected={endDate ? utcTimestampToPickerDate(endDate) : null}
          onChange={handleEndDateChange}
          maxDate={maxDate}
          peekNextMonth
          showMonthDropdown
          showYearDropdown
          dropdownMode="select"
          disabled={disabled}
          customInput={<Input className={classes.analysisPanelParamText} />}
          popperClassName={classes.calendarPopper}
          includeDates={pickerDates}
        >
          {todayButton(handleEndDateChange)}
        </DatePicker>
      </div>
    </div>
  );
}

const useStyles = makeStyles(() => ({
  container: {
    display: 'flex',
    flexDirection: 'column',
    marginBottom: 30,
    marginLeft: 10,
    width: '90%',
    color: 'black',
  },
  colorBlack: {
    color: 'black',
  },
  analysisPanelParamText: {
    width: '100%',
    color: 'black',
  },
  calendarPopper: {
    zIndex: 3,
  },
  dateRangePicker: {
    display: 'inline-block',
    marginRight: '15px',
    marginTop: '15px',
    minWidth: '125px',
    width: '100px',
  },
}));

export default DateRangeSelector;
