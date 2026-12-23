import { Box, GlobalStyles } from '@mui/material';
import { useSafeTranslation } from 'i18n';

interface DatePickerTodayButtonProps {
  onClick: () => void;
}

// Drop the children container's margin and padding so the bar spans the
// calendar like the built-in one.
const todayButtonGlobalStyles = {
  '.react-datepicker__children-container:has(> .react-datepicker__today-button)':
    {
      width: 'auto',
      margin: 0,
      padding: 0,
    },
};

// Undo the browser's button styles so react-datepicker's own
// .react-datepicker__today-button rules apply as on its built-in div.
const todayButtonSx = {
  display: 'block',
  width: '100%',
  margin: 0,
  border: 'none',
  borderTop: '1px solid #aeaeae',
  borderRadius: '0 0 0.3rem 0.3rem',
  font: 'inherit',
  fontWeight: 'bold',
  color: 'inherit',
};

/**
 * Today button placed as a react-datepicker child, for pickers whose Today
 * must select the UTC day. The built-in button selects the local day.
 * It keeps the built-in look: a full-width bar under the calendar.
 */
function DatePickerTodayButton({ onClick }: DatePickerTodayButtonProps) {
  const { t } = useSafeTranslation();

  return (
    <>
      <GlobalStyles styles={todayButtonGlobalStyles} />
      <Box
        component="button"
        type="button"
        className="react-datepicker__today-button"
        sx={todayButtonSx}
        onClick={onClick}
      >
        {t('Today')}
      </Box>
    </>
  );
}

export default DatePickerTodayButton;
