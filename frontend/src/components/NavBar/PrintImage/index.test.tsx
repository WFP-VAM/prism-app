import { render } from '@testing-library/react';
import { Panel } from 'config/types';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
// eslint-disable-next-line import/no-extraneous-dependencies
import thunk from 'redux-thunk';
import { TestBrowserRouter } from 'test/TestBrowserRouter';

import Download from '.';

const mockStore = configureStore([thunk]);

test('renders as expected', () => {
  const realDateNow = Date.now.bind(global.Date);
  const dateNowStub = jest.fn(() => 1530518207007);

  global.Date.now = dateNowStub;

  const store = mockStore({
    mapState: {
      layers: [],
      dateRange: { startDate: 1530518207007 },
      maplibreMap: () => {},
      errors: [],
      layersData: [],
      loadingLayerIds: [],
      boundaryRelationData: {},
    },
    serverState: { availableDates: {}, loading: false },
    anticipatoryActionDroughtState: {
      renderedDistricts: { 'Window 1': {}, 'Window 2': {} },
      filters: { selectedWindow: 'All' },
    },
    anticipatoryActionFloodState: {
      stations: [],
      selectedStation: null,
      selectedDate: null,
      forecastData: {},
      probabilitiesData: {},
      stationSummaryData: {},
      availableDates: [],
      view: 'home',
      loading: false,
      error: null,
    },
    analysisResultState: {
      isMapLayerActive: false,
    },
    leftPanelState: {
      tabValue: Panel.AnticipatoryActionDrought,
    },
    dashboardState: {
      dashboardTitle: 'Test Dashboard',
      columns: [],
      selectedDashboardIndex: 0,
    },
    adminNameTranslationState: {
      byLanguage: {},
    },
    cogLayerLoadingState: {
      loadingLayerIds: [],
      settledLayerIds: [],
    },
  });

  const { container } = render(
    <TestBrowserRouter>
      <Provider store={store}>
        <Download />
      </Provider>
    </TestBrowserRouter>,
  );
  expect(container).toMatchSnapshot();

  global.Date.now = realDateNow;
});
