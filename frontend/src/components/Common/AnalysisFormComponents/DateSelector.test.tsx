import { fireEvent, render, screen } from '@testing-library/react';
import timezoneMock from 'timezone-mock';

import DateRangeSelector from './DateRangeSelector';
import DateSelector from './DateSelector';

// Hazard dates are 12:00 UTC, which is the next local day at UTC+12 and
// beyond. The picker must still show and return the UTC day.
// 1 Jun and 3 Jun 2024 are available, 2 Jun is not.
const june1 = Date.UTC(2024, 5, 1, 12);
const june3 = Date.UTC(2024, 5, 3, 12);
const availableDates = [new Date(june1), new Date(june3)];

const timezones = [
  'US/Pacific',
  'Etc/GMT-12',
  'Etc/GMT-13',
  'Etc/GMT-14',
] as const;

const dayButton = (day: string) =>
  screen.getByRole('gridcell', {
    name: new RegExp(`June ${day}(st|nd|rd|th), 2024`),
  });

const expectOnlyAvailableDaysEnabled = () => {
  expect(dayButton('1')).not.toHaveClass('react-datepicker__day--disabled');
  expect(dayButton('2')).toHaveClass('react-datepicker__day--disabled');
  expect(dayButton('3')).not.toHaveClass('react-datepicker__day--disabled');
};

afterEach(() => {
  timezoneMock.unregister();
});

describe('analysis DateSelector across timezones', () => {
  test.each(timezones)(
    'enables the UTC day and returns 12:00 UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      const onDateChange = jest.fn();
      render(
        <DateSelector
          selectedDate={june1}
          onDateChange={onDateChange}
          availableDates={availableDates}
        />,
      );

      const input = screen.getByRole('textbox');
      expect(input).toHaveValue('Jun 1, 2024');
      fireEvent.click(input);

      expectOnlyAvailableDaysEnabled();

      fireEvent.click(dayButton('3'));
      expect(onDateChange).toHaveBeenCalledWith(june3);
    },
  );
});

describe('analysis DateRangeSelector across timezones', () => {
  test.each(timezones)(
    'enables the UTC day and returns 12:00 UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      const onStartDateChange = jest.fn();
      const onEndDateChange = jest.fn();
      render(
        <DateRangeSelector
          startDate={june1}
          endDate={june1}
          onStartDateChange={onStartDateChange}
          onEndDateChange={onEndDateChange}
          availableDates={availableDates}
        />,
      );

      const [startInput, endInput] = screen.getAllByRole('textbox');
      expect(startInput).toHaveValue('06/01/2024');
      expect(endInput).toHaveValue('06/01/2024');

      fireEvent.click(startInput);
      expectOnlyAvailableDaysEnabled();
      fireEvent.click(dayButton('3'));
      expect(onStartDateChange).toHaveBeenCalledWith(june3);

      fireEvent.click(endInput);
      fireEvent.click(dayButton('3'));
      expect(onEndDateChange).toHaveBeenCalledWith(june3);
    },
  );
});

// 20:00 UTC on 4 Jun is already 5 Jun at UTC+12 and beyond. Today's UTC day
// (4 Jun) has no data, so Today picks the latest available date, 3 Jun.
const june4Evening = Date.UTC(2024, 5, 4, 20);

describe('analysis date pickers Today button', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each(timezones)(
    'DateSelector picks the latest available UTC day and closes in %s',
    timezone => {
      timezoneMock.register(timezone);
      jest.spyOn(Date, 'now').mockReturnValue(june4Evening);
      const onDateChange = jest.fn();
      render(
        <DateSelector
          selectedDate={june1}
          onDateChange={onDateChange}
          availableDates={availableDates}
        />,
      );

      fireEvent.click(screen.getByRole('textbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Today' }));

      expect(onDateChange).toHaveBeenCalledWith(june3);
      expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();
    },
  );

  test.each(timezones)(
    'DateRangeSelector picks the latest available UTC day and closes in %s',
    timezone => {
      timezoneMock.register(timezone);
      jest.spyOn(Date, 'now').mockReturnValue(june4Evening);
      const onStartDateChange = jest.fn();
      const onEndDateChange = jest.fn();
      render(
        <DateRangeSelector
          startDate={june1}
          endDate={june1}
          onStartDateChange={onStartDateChange}
          onEndDateChange={onEndDateChange}
          availableDates={availableDates}
        />,
      );

      const [startInput, endInput] = screen.getAllByRole('textbox');
      fireEvent.click(startInput);
      fireEvent.click(screen.getByRole('button', { name: 'Today' }));
      expect(onStartDateChange).toHaveBeenCalledWith(june3);
      expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();

      fireEvent.click(endInput);
      fireEvent.click(screen.getByRole('button', { name: 'Today' }));
      expect(onEndDateChange).toHaveBeenCalledWith(june3);
      expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();
    },
  );

  test('does nothing but close when no date is on or before today', () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2024, 4, 31, 12));
    const onDateChange = jest.fn();
    render(
      <DateSelector
        selectedDate={june1}
        onDateChange={onDateChange}
        availableDates={availableDates}
      />,
    );

    fireEvent.click(screen.getByRole('textbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(onDateChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();
  });
});
