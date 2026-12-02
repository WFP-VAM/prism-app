import { createStyles, makeStyles, Typography } from '@material-ui/core';
import { DateRangeType } from 'config/types';
import { format } from 'date-fns';
import { locales } from 'i18n';
import { DateFormat } from 'utils/name-utils';

function TimelineLabel({
  locale,
  date,
  showDraggingCursor,
}: TimelineLabelProps) {
  const classes = useStyles();

  if (date.isFirstDay) {
    return (
      <Typography
        variant="body2"
        className={classes.dateItemLabel}
        style={{ cursor: showDraggingCursor ? 'ew-resize' : 'default' }}
        // prevent click on the label from triggering the date selection
        onClick={e => e.stopPropagation()}
      >
        {format(
          date.value,
          // Show the year on January; compare the month number, not the
          // (localized) month name.
          new Date(date.value).getUTCMonth() === 0
            ? DateFormat.ShortMonthYear
            : DateFormat.ShortMonth,
          {
            locale: locales[locale],
          },
        )}
      </Typography>
    );
  }
  return <div className={classes.dayItem} />;
}

const useStyles = makeStyles(() =>
  createStyles({
    dateItemLabel: {
      color: '#101010',
      position: 'absolute',
      top: 33,
      textAlign: 'left',
      paddingLeft: 2,
      minWidth: 400,
      fontWeight: 'bold',
      zIndex: 1,
    },
    dayItem: {
      position: 'absolute',
      height: 10,
      marginLeft: '-1px',
      borderLeft: '1px solid #ededed',
      zIndex: -1,
    },
  }),
);

export interface TimelineLabelProps {
  locale: string;
  date: DateRangeType;
  showDraggingCursor: boolean;
}

export default TimelineLabel;
