import 'react-range-slider-input/dist/style.css';
import './slider.css';

import { Box, createStyles, makeStyles, Typography } from '@material-ui/core';
import { useSafeTranslation } from 'i18n';
import React from 'react';
import RangeSlider from 'react-range-slider-input';
import { getFormattedDate } from 'utils/date-utils';
import { useDateLocale } from 'utils/dateLocale';
import { DateFormat } from 'utils/name-utils';

const useStyles = makeStyles(() =>
  createStyles({
    sliderContainer: {
      width: 'calc(100% - 4rem)',
      marginLeft: 'auto',
      marginRight: 'auto',
      paddingTop: '1rem',
      paddingBottom: '2rem',
    },
    textLabel: {
      color: 'black',
    },
  }),
);

/** `21-Dec-2025` for an ISO date label; other labels pass through. */
function formatSliderDate(label: string, dateLocale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(label);
  if (!match) {
    return label;
  }
  return getFormattedDate(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
    DateFormat.DayFirstHyphenMonthName,
    dateLocale,
  ) as string;
}

interface DateSliderProps {
  chartSelectedDateRange: [string, string];
  chartRange: [number, number];
  setChartRange: React.Dispatch<React.SetStateAction<[number, number]>>;
  maxDataTicks: number;
  disabled: boolean;
}

function DateSlider({
  chartSelectedDateRange,
  chartRange,
  setChartRange,
  maxDataTicks,
  disabled,
}: DateSliderProps) {
  const classes = useStyles();

  const { t } = useSafeTranslation();
  const dateLocale = useDateLocale();

  return (
    <Box className={classes.sliderContainer}>
      <Box
        style={{
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingBottom: '0.5em',
        }}
      >
        <Box
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Typography className={classes.textLabel} variant="body2">
            {t('Start')}
          </Typography>
          {': '}
          <Typography className={classes.textLabel}>
            {formatSliderDate(chartSelectedDateRange[0], dateLocale)}
          </Typography>
        </Box>

        <Box
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Typography className={classes.textLabel} variant="body2">
            {t('End')}
          </Typography>
          {': '}
          <Typography className={classes.textLabel}>
            {formatSliderDate(chartSelectedDateRange[1], dateLocale)}
          </Typography>
        </Box>
      </Box>

      <RangeSlider
        value={chartRange}
        onInput={setChartRange}
        min={1}
        max={maxDataTicks}
        step={1}
        disabled={disabled}
      />
    </Box>
  );
}

export default DateSlider;
