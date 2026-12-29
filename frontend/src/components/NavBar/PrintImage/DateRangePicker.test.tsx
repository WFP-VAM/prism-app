import { fireEvent, render, screen } from '@testing-library/react';
import timezoneMock from 'timezone-mock';

import DateRangePicker from './DateRangePicker';
import PrintConfigContext from './printConfig.context';

// Layer dates are 12:00 UTC, which is the next local day at UTC+12 and beyond.
// 1 Jun and 3 Jun 2024 have data, 2 Jun does not.
const june1 = Date.UTC(2024, 5, 1, 12);
const june3 = Date.UTC(2024, 5, 3, 12);

jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useSelector: () => ({}),
}));

jest.mock('config/utils', () => ({
  ...jest.requireActual('config/utils'),
  LayerDefinitions: {
    rain: { id: 'rain', type: 'wms' },
    rain_cog: { id: 'rain_cog', type: 'cog' },
  },
}));

jest.mock('utils/server-utils', () => ({
  ...jest.requireActual('utils/server-utils'),
  getPossibleDatesForLayer: () => [
    { displayDate: Date.UTC(2024, 5, 1, 12), queryDate: 0 },
    { displayDate: Date.UTC(2024, 5, 3, 12), queryDate: 0 },
  ],
}));

const dayButton = (day: string) =>
  screen.getByRole('gridcell', {
    name: new RegExp(`June ${day}(st|nd|rd|th), 2024`),
  });

afterEach(() => {
  timezoneMock.unregister();
});

describe('batch export DateRangePicker across timezones', () => {
  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'enables the UTC days and stores 12:00 UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      let dateRange = { startDate: june1 as number | null, endDate: null };
      const setDateRange = jest.fn(update => {
        dateRange = update(dateRange);
      });
      render(
        <PrintConfigContext.Provider
          value={
            {
              printConfig: {
                selectedLayerId: 'rain',
                dateRange: { startDate: june1, endDate: null },
                setDateRange,
              },
            } as any
          }
        >
          <DateRangePicker />
        </PrintConfigContext.Provider>,
      );

      const [startInput, endInput] = screen.getAllByRole('textbox');
      // jsdom's browser locale is en-US, so the typed format is MM/dd/yyyy.
      expect(startInput).toHaveValue('06/01/2024');

      fireEvent.click(endInput);
      expect(dayButton('1')).not.toHaveClass('react-datepicker__day--disabled');
      expect(dayButton('2')).toHaveClass('react-datepicker__day--disabled');
      expect(dayButton('3')).not.toHaveClass('react-datepicker__day--disabled');

      fireEvent.click(dayButton('3'));
      expect(dateRange.endDate).toBe(june3);
    },
  );

  test('reopens on the selected month, not the latest one', () => {
    const january2023 = Date.UTC(2023, 0, 10, 12);
    render(
      <PrintConfigContext.Provider
        value={
          {
            printConfig: {
              selectedLayerId: 'rain',
              dateRange: { startDate: january2023, endDate: null },
              setDateRange: jest.fn(),
            },
          } as any
        }
      >
        <DateRangePicker />
      </PrintConfigContext.Provider>,
    );

    const [startInput, endInput] = screen.getAllByRole('textbox');
    fireEvent.click(startInput);
    expect(
      screen.getByRole('gridcell', { name: /January 10th, 2023/ }),
    ).toBeInTheDocument();

    // With no end date yet, the end picker opens on the latest data.
    fireEvent.click(endInput);
    expect(
      screen.getAllByRole('gridcell', { name: /June 3rd, 2024/ }).length,
    ).toBeGreaterThan(0);
  });

  test('lists dates for COG layers, not only WMS layers', () => {
    render(
      <PrintConfigContext.Provider
        value={
          {
            printConfig: {
              selectedLayerId: 'rain_cog',
              dateRange: { startDate: june1, endDate: null },
              setDateRange: jest.fn(),
            },
          } as any
        }
      >
        <DateRangePicker />
      </PrintConfigContext.Provider>,
    );

    const [, endInput] = screen.getAllByRole('textbox');
    fireEvent.click(endInput);
    expect(dayButton('3')).not.toHaveClass('react-datepicker__day--disabled');
    expect(dayButton('2')).toHaveClass('react-datepicker__day--disabled');
  });
});
