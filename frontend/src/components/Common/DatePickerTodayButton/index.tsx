import { makeStyles } from '@material-ui/core';
import { useSafeTranslation } from 'i18n';

interface DatePickerTodayButtonProps {
  onClick: () => void;
}

/**
 * Today button placed as a react-datepicker child, for pickers whose Today
 * must select the UTC day. The built-in button selects the local day.
 * It keeps the built-in look: a full-width bar under the calendar.
 */
function DatePickerTodayButton({ onClick }: DatePickerTodayButtonProps) {
  const classes = useStyles();
  const { t } = useSafeTranslation();

  return (
    <button
      type="button"
      className={`react-datepicker__today-button ${classes.button}`}
      onClick={onClick}
    >
      {t('Today')}
    </button>
  );
}

// Undo the browser's button styles so react-datepicker's own
// .react-datepicker__today-button rules apply as on its built-in div, and
// drop the children container's margin and padding so the bar spans the
// calendar like the built-in one.
const useStyles = makeStyles(() => ({
  '@global': {
    '.react-datepicker__children-container:has(> .react-datepicker__today-button)':
      {
        width: 'auto',
        margin: 0,
        padding: 0,
      },
  },
  button: {
    display: 'block',
    width: '100%',
    margin: 0,
    border: 'none',
    borderTop: '1px solid #aeaeae',
    borderRadius: '0 0 0.3rem 0.3rem',
    font: 'inherit',
    fontWeight: 'bold',
    color: 'inherit',
  },
}));

export default DatePickerTodayButton;
