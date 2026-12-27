import { Box, Typography } from '@material-ui/core';
import { DateRangeType } from 'config/types';
import { RootState } from 'context/store';
import { useSelector } from 'react-redux';
import { datesAreEqualWithoutTime, getFormattedDate } from 'utils/date-utils';
import { useDateLocale } from 'utils/dateLocale';
import { DateFormat } from 'utils/name-utils';

interface AAFloodTooltipContentProps {
  date: DateRangeType;
}

function AAFloodTooltipContent({ date }: AAFloodTooltipContentProps) {
  const { availableDates } = useSelector(
    (state: RootState) => state.anticipatoryActionFloodState,
  );
  const dateLocale = useDateLocale();
  const dateString = getFormattedDate(
    date.value,
    DateFormat.DayFirstHyphenMonthName,
    dateLocale,
  );

  // Find the date info for the selected date
  const dateInfo = availableDates.find(d =>
    datesAreEqualWithoutTime(d.displayDate, date.value),
  );

  if (!dateInfo) {
    return <Typography>{dateString}</Typography>;
  }

  const severityColor = dateInfo?.color || '#4CAF50';

  return (
    <Box style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <Typography>{dateString}</Typography>
      <div
        style={{
          width: '12px',
          height: '12px',
          borderRadius: '50%',
          backgroundColor: severityColor,
        }}
      />
    </Box>
  );
}

export default AAFloodTooltipContent;
