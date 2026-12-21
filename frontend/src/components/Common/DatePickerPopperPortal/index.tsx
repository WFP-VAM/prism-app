import { makeStyles } from '@material-ui/core';
import { FC, ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders the react-datepicker popper in body so ancestors that clip
 * (overflow hidden) or stack (map, dialogs) do not hide or swallow pointer
 * events on the calendar.
 */
const DatePickerPopperPortal: FC<{ children?: ReactNode }> = ({ children }) => {
  const classes = useStyles();
  return typeof document !== 'undefined'
    ? createPortal(
        <div className={classes.root}>{children}</div>,
        document.body,
      )
    : null;
};

const useStyles = makeStyles(() => ({
  root: {
    // Above MUI dialogs and modals (1300).
    '& .react-datepicker-popper': { zIndex: 1500 },
  },
}));

export default DatePickerPopperPortal;
