import { fireEvent, render, screen } from '@testing-library/react';
import {
  CoverageWindow,
  DatesPropagation,
  PanelSize,
  ReferenceDateTimestamp,
  Validity,
} from 'config/types';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import timezoneMock from 'timezone-mock';
import {
  generateIntermediateDateItemFromValidity,
  getAvailableDatesForLayer,
} from 'utils/server-utils';

import DateSelector from '.';

jest.mock('react-router-dom', () => ({
  useHistory: () => ({
    replace: jest.fn(),
    location: {
      search: '',
    },
  }),
}));
jest.mock('components/Notifier', () => 'mock-Notifier');
const mockTimelineItems = jest.fn();
jest.mock('./TimelineItems', () => (props: unknown) => {
  mockTimelineItems(props);
  return 'mock-timelineitems';
});

const mockStore = configureStore([]);

const makeStore = () =>
  mockStore({
    mapState: {
      layers: [],
      dateRange: { startDate: 1678528800000 },
      maplibreMap: () => {},
      errors: [],
      layersData: [],
      loadingLayerIds: [],
      boundaryRelationData: {},
    },
    leftPanelState: {
      panelSize: PanelSize.medium,
    },
    serverState: { availableDates: {}, loading: false },
    anticipatoryActionDroughtState: {
      availableDates: undefined,
    },
    anticipatoryActionStormState: {
      availableDates: undefined,
    },
  });

test('renders as expected with a single date', () => {
  const realDateNow = Date.now.bind(global.Date);
  const dateNowStub = jest.fn(() => 1530518207007);

  global.Date.now = dateNowStub;

  const store = makeStore();

  const { container } = render(
    <Provider store={store}>
      <DateSelector />
    </Provider>,
  );

  expect(container).toMatchSnapshot();

  global.Date.now = realDateNow;
});

test('calculates correct coverageWindow for a date array', async () => {
  const dates = [
    new Date('2024-09-01T12:00:00Z').getTime() as ReferenceDateTimestamp,
    new Date('2024-09-11T12:00:00Z').getTime() as ReferenceDateTimestamp,
  ];
  const val: Validity = {
    forward: 1,
    mode: DatesPropagation.DEKAD,
  };
  const cv: CoverageWindow = {
    forward: 1,
    backward: 2,
    mode: DatesPropagation.DEKAD,
  };
  const res = generateIntermediateDateItemFromValidity(dates, val, cv);
  expect(res.length).toEqual(20);

  expect(res.at(0)!.startDate).toEqual(
    new Date('2024-08-11T12:00:00Z').getTime(),
  );
  expect(res.at(0)!.queryDate).toEqual(dates.at(0));
  expect(res.at(0)!.endDate).toEqual(
    new Date('2024-09-10T12:00:00Z').getTime(),
  );

  expect(res.at(-1)!.startDate).toEqual(
    new Date('2024-08-21T12:00:00Z').getTime(),
  );
  expect(res.at(-1)!.queryDate).toEqual(dates.at(-1));
  expect(res.at(-1)!.endDate).toEqual(
    new Date('2024-09-20T12:00:00Z').getTime(),
  );
  expect(res).toMatchSnapshot();
});

test('renders correct dates for rainfall_agg_6month over 2025', async () => {
  const realDateNow = Date.now.bind(global.Date);
  const dateNowStub = jest.fn(() => 1530518207007);

  global.Date.now = dateNowStub;

  const mockState = {
    mapState: {
      layers: [],
      dateRange: { startDate: 1678528800000 },
    },
    serverState: { availableDates: {}, loading: false },
    serverPreloadState: {
      WMSLayerDates: {
        // availableDates dates from 11/oct/2024 to 01/nov/2025
        // every dekad
        // TODO: there is an edge-case when the latest date here
        // has a validity including "today", maybe run the test twice
        // with a mocked "today" date just after this, and far in the future
        rainfall_agg_6month: [
          1728648000000, 1729512000000, 1730462400000, 1731326400000,
          1732190400000, 1733054400000, 1733918400000, 1734782400000,
          1735732800000, 1736596800000, 1737460800000, 1738411200000,
          1739275200000, 1740139200000, 1740830400000, 1741694400000,
          1742558400000, 1743508800000, 1744372800000, 1745236800000,
          1746100800000, 1746964800000, 1747828800000, 1748779200000,
          1749643200000, 1750507200000, 1751371200000, 1752235200000,
          1753099200000, 1754049600000, 1754913600000, 1755777600000,
          1756728000000, 1757592000000, 1758456000000, 1759320000000,
          1760184000000, 1761048000000, 1761998400000,
        ],
      },
    },
  };
  const store = mockStore(mockState);

  const availableDates = await getAvailableDatesForLayer(
    // @ts-ignore
    store.getState,
    'rainfall_agg_6month',
  );
  // array starts on 01/may/2024 until 31/oct/2025
  const ad = availableDates.rainfall_agg_6month;
  expect(ad.length).toEqual(396);
  // @ts-ignore
  expect(ad.at(0).displayDate).toEqual(
    mockState.serverPreloadState.WMSLayerDates.rainfall_agg_6month.at(0),
  );
  // @ts-ignore
  expect(ad.at(-1).displayDate).toEqual(
    // last available date + 1 dekad
    new Date('2025-11-10T12:00:00Z').getTime(),
  );

  expect(availableDates).toMatchSnapshot();

  global.Date.now = realDateNow;
});

test('renders correct dates for rainfall_agg_1month over 2025', async () => {
  const realDateNow = Date.now.bind(global.Date);
  const dateNowStub = jest.fn(() => 1530518207007);

  global.Date.now = dateNowStub;

  const mockState = {
    mapState: {
      layers: [],
      dateRange: { startDate: 1678528800000 },
    },
    serverState: { availableDates: {}, loading: false },
    serverPreloadState: {
      WMSLayerDates: {
        // availableDates dates from 11/oct/2024 to 01/nov/2025
        // every dekad
        rainfall_agg_1month: [
          1728648000000, 1729512000000, 1730462400000, 1731326400000,
          1732190400000, 1733054400000, 1733918400000, 1734782400000,
          1735732800000, 1736596800000, 1737460800000, 1738411200000,
          1739275200000, 1740139200000, 1740830400000, 1741694400000,
          1742558400000, 1743508800000, 1744372800000, 1745236800000,
          1746100800000, 1746964800000, 1747828800000, 1748779200000,
          1749643200000, 1750507200000, 1751371200000, 1752235200000,
          1753099200000, 1754049600000, 1754913600000, 1755777600000,
          1756728000000, 1757592000000, 1758456000000, 1759320000000,
          1760184000000, 1761048000000, 1761998400000,
        ],
      },
    },
  };
  const store = mockStore(mockState);

  const availableDates = await getAvailableDatesForLayer(
    // @ts-ignore
    store.getState,
    'rainfall_agg_1month',
  );
  // array starts on 01/may/2024 until 31/oct/2025
  const ad = availableDates.rainfall_agg_1month;
  // 396 is the number of days between the 2 ends of WMSLayerDates
  // defined in the mock above. The array should have a single element
  // per day over the entire duration.
  expect(ad.length).toEqual(396);

  // check start/endDates
  expect(ad.at(0)?.startDate).toEqual(
    new Date('2024-09-21T12:00:00Z').getTime(),
  );
  expect(availableDates).toMatchSnapshot();

  global.Date.now = realDateNow;
});

describe('timeline days across timezones', () => {
  // Timeline days are 12:00 UTC, which is the next local day at UTC+12 and
  // beyond (e.g. New Zealand). Labels must still show the UTC day.
  type Day = { label: string; date: string; isFirstDay: boolean };
  const renderTimeline = (): Day[] => {
    mockTimelineItems.mockClear();
    render(
      <Provider store={makeStore()}>
        <DateSelector />
      </Provider>,
    );
    return mockTimelineItems.mock.lastCall[0].dateRange.map(
      ({ label, date, isFirstDay }: Day) => ({ label, date, isFirstDay }),
    );
  };
  const expected = renderTimeline();

  afterEach(() => {
    timezoneMock.unregister();
  });

  test('marks the first day of each month in UTC', () => {
    expect(expected.length).toBeGreaterThan(0);
    expected.forEach(day => {
      expect(day.isFirstDay).toBe(day.date.endsWith('-01'));
    });
  });

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'Should match UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      expect(renderTimeline()).toEqual(expected);
    },
  );
});

describe('date picker days across timezones', () => {
  // 1 Jun and 3 Jun 2024, both 12:00 UTC. 2 Jun is not available.
  const june1 = Date.UTC(2024, 5, 1, 12);
  const june3 = Date.UTC(2024, 5, 3, 12);
  const dateItem = (displayDate: number) => ({
    displayDate,
    queryDate: displayDate,
    startDate: displayDate,
    endDate: displayDate,
  });

  const makePickerStore = () =>
    mockStore({
      mapState: {
        layers: [{ id: 'rainfall', type: 'wms', opacity: 1 }],
        dateRange: { startDate: june1 },
        maplibreMap: () => {},
        errors: [],
        layersData: [],
        loadingLayerIds: [],
        boundaryRelationData: {},
      },
      leftPanelState: {
        panelSize: PanelSize.medium,
      },
      serverState: {
        availableDates: {
          rainfall: [dateItem(june1), dateItem(june3)],
        },
        loading: false,
        loadingLayerIds: [],
      },
      anticipatoryActionDroughtState: {
        availableDates: undefined,
      },
      anticipatoryActionStormState: {
        availableDates: undefined,
      },
    });

  const openPicker = () => {
    const store = makePickerStore();
    render(
      <Provider store={store}>
        <DateSelector />
      </Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Jun 1, 2024' }));
    return store;
  };

  const dayButton = (day: string) =>
    screen.getByRole('gridcell', {
      name: new RegExp(`June ${day}(st|nd|rd|th), 2024`),
    });

  afterEach(() => {
    timezoneMock.unregister();
  });

  test.each(['US/Pacific', 'Etc/GMT-12', 'Etc/GMT-13', 'Etc/GMT-14'] as const)(
    'enables the UTC day and stores 12:00 UTC in %s',
    timezone => {
      timezoneMock.register(timezone);
      const store = openPicker();

      expect(dayButton('1')).not.toHaveClass('react-datepicker__day--disabled');
      expect(dayButton('2')).toHaveClass('react-datepicker__day--disabled');
      expect(dayButton('3')).not.toHaveClass('react-datepicker__day--disabled');

      fireEvent.click(dayButton('3'));

      expect(store.getActions()).toContainEqual({
        type: 'mapState/updateDateRange',
        payload: { startDate: june3 },
      });
    },
  );
});
