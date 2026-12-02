import {
  Box,
  createStyles,
  Input,
  InputAdornment,
  makeStyles,
  Typography,
} from '@material-ui/core';
import { DateRangeRounded } from '@material-ui/icons';
import { useSafeTranslation } from 'i18n';
import React, { memo } from 'react';
import DatePicker from 'react-datepicker';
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
              selected={startDate ? new Date(startDate) : null}
              onChange={(date: Date | null) =>
                setStartDate(date?.getTime() ?? startDate)
              }
              maxDate={new Date()}
              todayButton={t('Today')}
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
            />
          </Box>

          <Box p={2} style={{ borderBottom: '1px solid #858585' }}>
            <Typography className={styles.textLabel} variant="body2">
              {`${t(endLabel)}: `}
            </Typography>
            <DatePicker
              locale={datePickerLocale}
              dateFormat="PP"
              selected={endDate ? new Date(endDate) : null}
              onChange={(date: Date | null) =>
                setEndDate(date?.getTime() ?? endDate)
              }
              maxDate={new Date()}
              todayButton={t('Today')}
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
            />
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
