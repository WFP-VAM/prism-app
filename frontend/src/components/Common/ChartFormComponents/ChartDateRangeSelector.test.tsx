import { fireEvent, render, screen } from '@testing-library/react';
import TimePeriodSelector from 'components/MapView/LeftPanel/ChartsPanel/TimePeriodSelector';
import timezoneMock from 'timezone-mock';

import ChartDateRangeSelector from './ChartDateRangeSelector';

// Chart requests use the UTC day of the stored timestamp. At UTC+12 and beyond,
// local midnight is still the previous UTC day, so the pickers must show and
// return the UTC day, stored at 12:00 UTC.
const june1 = Date.UTC(2024, 5, 1, 12);
const june3 = Date.UTC(2024, 5, 3, 12);
// 20:00 UTC on 4 Jun is already 5 Jun at UTC+12 and beyond.
const june4Evening = Date.UTC(2024, 5, 4, 20);
const june4 = Date.UTC(2024, 5, 4, 12);

const timezones = ['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13'] as const;

const dayButton = (day: string) =>
  screen.getByRole('gridcell', {
    name: new RegExp(`June ${day}(st|nd|rd|th), 2024`),
  });

afterEach(() => {
  timezoneMock.unregister();
  jest.restoreAllMocks();
});

const renderers = {
  ChartDateRangeSelector: (
    onStart: jest.Mock,
    onEnd: jest.Mock,
    start = june1,
  ) =>
    render(
      <ChartDateRangeSelector
        startDate={start}
        endDate={june1}
        onStartDateChange={onStart}
        onEndDateChange={onEnd}
      />,
    ),
  TimePeriodSelector: (onStart: jest.Mock, onEnd: jest.Mock, start = june1) =>
    render(
      <TimePeriodSelector
        startDate={start}
        setStartDate={onStart}
        endDate={june1}
        setEndDate={onEnd}
        title={null}
        startLabel="Start"
        endLabel="End"
      />,
    ),
};

describe.each(Object.entries(renderers))('%s', (_name, renderPicker) => {
  test.each(timezones)('shows and returns the UTC day in %s', timezone => {
    timezoneMock.register(timezone);
    jest.spyOn(Date, 'now').mockReturnValue(june4Evening);
    const onStart = jest.fn();
    const onEnd = jest.fn();
    renderPicker(onStart, onEnd);

    const [startInput, endInput] = screen.getAllByRole('textbox');
    expect(startInput).toHaveValue('Jun 1, 2024');
    expect(endInput).toHaveValue('Jun 1, 2024');

    fireEvent.click(startInput);
    fireEvent.click(dayButton('3'));
    expect(onStart).toHaveBeenCalledWith(june3);

    fireEvent.click(endInput);
    fireEvent.click(dayButton('3'));
    expect(onEnd).toHaveBeenCalledWith(june3);
  });

  test.each(timezones)(
    "Today picks today's UTC day and closes in %s",
    timezone => {
      timezoneMock.register(timezone);
      jest.spyOn(Date, 'now').mockReturnValue(june4Evening);
      const onStart = jest.fn();
      renderPicker(onStart, jest.fn());

      fireEvent.click(screen.getAllByRole('textbox')[0]);
      // 5 Jun is still in the future in UTC.
      expect(dayButton('5')).toHaveClass('react-datepicker__day--disabled');
      fireEvent.click(screen.getByRole('button', { name: 'Today' }));

      expect(onStart).toHaveBeenCalledWith(june4);
      expect(screen.queryByRole('gridcell')).not.toBeInTheDocument();
    },
  );
});
