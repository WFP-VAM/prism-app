import { act, render } from '@testing-library/react';
import { WMSLayerProps } from 'config/types';
import { useState } from 'react';

import ChartSection from '.';

jest.mock('components/Common/Chart', () => ({
  __esModule: true,
  default: () => null,
}));

// Stable like the real hook, which memoises its result.
const mockChartData = {
  chartDataset: {
    columns: ['Date', 'd1'],
    rows: [
      { Date: 'Date', d1: 'Rainfall' },
      { Date: '2024-01-01', d1: 1 },
      { Date: '2024-01-11', d1: 2 },
      { Date: '2024-01-21', d1: 3 },
    ],
  },
  isLoading: false,
  error: null,
  chartConfig: { type: 'line', stacked: false, category: 'Date', data: 'd' },
  chartTitle: '',
  chartSubtitle: '',
};

jest.mock('utils/chart-hooks', () => ({
  useChartData: () => mockChartData,
}));

// The panel resets the shared range when the selection changes. A chart that
// stays mounted must report its own dates, not the range it was extended to.
test('a reset range is rebuilt from the chart data, not the old range', () => {
  let reset: () => void = () => {};
  let latestRange: [string, string] = ['', ''];
  let latestTicks = 0;

  function Panel() {
    const [range, setRange] = useState<[string, string]>([
      '2023-12-01',
      '2024-01-21',
    ]);
    const [ticks, setTicks] = useState(0);
    latestRange = range;
    latestTicks = ticks;
    reset = () => {
      setRange(['', '']);
      setTicks(0);
    };
    return (
      <ChartSection
        chartLayer={{ id: 'rain', title: 'Rain' } as WMSLayerProps}
        adminProperties={{}}
        adminLevel={1}
        startDate={Date.UTC(2023, 0, 1)}
        endDate={Date.UTC(2024, 0, 31)}
        dataForCsv={{ current: {} }}
        chartMaxDateRange={range}
        setChartMaxDateRange={setRange}
        setMaxDataTicks={setTicks}
      />
    );
  }

  render(<Panel />);
  expect(latestRange).toEqual(['2023-12-01', '2024-01-21']);

  act(() => reset());

  expect(latestRange).toEqual(['2024-01-01', '2024-01-21']);
  // Header row plus three dekads.
  expect(latestTicks).toBe(4);
});
