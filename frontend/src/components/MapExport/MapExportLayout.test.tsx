import '@testing-library/jest-dom';

import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import { render } from '@testing-library/react';
import { store } from 'context/store';
import muiTheme from 'muiTheme';
import { Provider } from 'react-redux';
import timezoneMock from 'timezone-mock';

import MapExportLayout from './MapExportLayout';
import { AspectRatio, MapExportToggles } from './types';
jest.mock('react-map-gl/maplibre', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: ({ children }: any) =>
      React.createElement('div', { 'data-testid': 'map-gl' }, children),
    Layer: () => 'mock-Layer',
    Source: () => 'mock-Source',
    Marker: () => 'mock-Marker',
  };
});
jest.mock('components/MapView/Legends/LegendItemsList', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: () =>
      React.createElement(
        'div',
        { 'data-testid': 'legend-items' },
        'mock-LegendItemsList',
      ),
  };
});
jest.mock('utils/map-utils', () => ({
  useAAMarkerScalePercent: () => 1,
  getLayerMapId: (id: string, type?: string) =>
    `layer-${id}${type ? `-${type}` : ''}`,
  isLayerOnView: () => false,
  firstBoundaryOnView: () => undefined,
}));
jest.mock('utils/useOnResizeObserver', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: () => [
      React.createRef(),
      { width: 800, height: 600 }, // Mock container dimensions for tests
    ],
  };
});
jest.mock(
  'components/MapView/Layers/AnticipatoryActionFloodLayer/FloodStationMarker',
  () => ({
    FloodStationMarker: () => 'mock-FloodStationMarker',
  }),
);
const defaultToggles: MapExportToggles = {
  fullLayerDescription: false,
  countryMask: false,
  mapLabelsVisibility: true,
  logoVisibility: true,
  legendVisibility: true,
  footerVisibility: true,
};
const defaultProps = {
  toggles: defaultToggles,
  aspectRatio: 'Auto' as AspectRatio,
  onMapDimensionsChange: jest.fn(),
  onBoundsChange: jest.fn(),
  titleText: '',
  footerText: '',
  footerTextSize: 12,
  logoPosition: 0,
  logoScale: 1,
  legendPosition: 0,
  legendScale: 1,
  mapStyle: 'mock-style',
};
describe('MapExportLayout', () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-12-01'));
  });
  afterAll(() => {
    jest.useRealTimers();
  });
  test('shows title when titleText provided', () => {
    const { getByText } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} titleText="Test Export Title" />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(getByText('Test Export Title')).toBeInTheDocument();
  });
  test('hides title when titleText empty', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} titleText="" />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(container.querySelector('.titleOverlay')).not.toBeInTheDocument();
  });
  test('shows logo when logoVisibility is true and logo provided', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              logo="test-logo.png"
              titleText="Test Title"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const logoImg = container.querySelector('img[alt="logo"]');
    expect(logoImg).toBeInTheDocument();
  });
  test('hides logo when logoVisibility is false', () => {
    const toggles = { ...defaultToggles, logoVisibility: false };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              logo="test-logo.png"
              titleText="Test Title"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const logoImg = container.querySelector('img[alt="logo"]');
    expect(logoImg).not.toBeInTheDocument();
  });
  test('positions logo left when logoPosition is 0', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              logo="test-logo.png"
              logoPosition={0}
              titleText="Test Title"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const logoImg = container.querySelector('img[alt="logo"]') as HTMLElement;
    expect(logoImg?.style.left).toBe('8px');
    expect(logoImg?.style.right).toBe('auto');
  });
  test('positions logo right when logoPosition is 1', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              logo="test-logo.png"
              logoPosition={1}
              titleText="Test Title"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const logoImg = container.querySelector('img[alt="logo"]') as HTMLElement;
    expect(logoImg?.style.left).toBe('auto');
    expect(logoImg?.style.right).toBe('8px');
  });
  test('shows legend when legendVisibility is true', () => {
    const { getByTestId } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(getByTestId('legend-items')).toBeInTheDocument();
  });
  test('hides legend when legendVisibility is false', () => {
    const toggles = { ...defaultToggles, legendVisibility: false };
    const { queryByTestId } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} toggles={toggles} />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(queryByTestId('legend-items')).not.toBeInTheDocument();
  });
  test('shows footer when footerVisibility is true and footerText provided', () => {
    const { getByText } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} footerText="Test Footer" />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(getByText('Test Footer')).toBeInTheDocument();
  });
  test('hides footer when footerVisibility is false', () => {
    const toggles = { ...defaultToggles, footerVisibility: false };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              footerText="Test Footer"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    expect(container.querySelector('.footerOverlay')).not.toBeInTheDocument();
  });
  test('renders country mask when countryMask is true and polygon provided', () => {
    const toggles = { ...defaultToggles, countryMask: true };
    const mockPolygon = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: {},
    };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              adminAreaClipPolygon={mockPolygon as any}
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    // ClipProvider wraps map layers when a clip polygon is supplied
    expect(
      container.querySelector('[data-testid="map-gl"]'),
    ).toBeInTheDocument();
  });
  test('applies logo scale correctly', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              logo="test-logo.png"
              logoScale={1.5}
              titleText="Test Title"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const logoImg = container.querySelector('img[alt="logo"]') as HTMLElement;
    // logoHeight = 32 * 1.5 = 48
    expect(logoImg?.style.height).toBe('48px');
  });
  test('applies legend scale correctly', () => {
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} legendScale={0.7} />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const legendContainer = container.querySelector(
      '[data-testid="legend-items"]',
    )?.parentElement;
    expect(legendContainer?.style.transform).toBe('scale(0.7)');
  });
  test('applies footer text size correctly', () => {
    const { getByText } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              footerText="Test Footer"
              footerTextSize={16}
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const footerText = getByText('Test Footer');
    expect(footerText).toHaveStyle({ fontSize: '16px' });
  });
  test('shows bottom logo when bottomLogoVisibility is true and bottomLogo provided', () => {
    const toggles = { ...defaultToggles, bottomLogoVisibility: true };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              bottomLogo="test-bottom-logo.png"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const bottomLogoImg = container.querySelector('img[alt="bottomLogo"]');
    expect(bottomLogoImg).toBeInTheDocument();
  });
  test('hides bottom logo when bottomLogoVisibility is false', () => {
    const toggles = { ...defaultToggles, bottomLogoVisibility: false };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              bottomLogo="test-bottom-logo.png"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const bottomLogoImg = container.querySelector('img[alt="bottomLogo"]');
    expect(bottomLogoImg).not.toBeInTheDocument();
  });
  test('hides bottom logo when bottomLogo is not provided', () => {
    const toggles = { ...defaultToggles, bottomLogoVisibility: true };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} toggles={toggles} />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const bottomLogoImg = container.querySelector('img[alt="bottomLogo"]');
    expect(bottomLogoImg).not.toBeInTheDocument();
  });
  test('applies bottom logo scale correctly', () => {
    const toggles = { ...defaultToggles, bottomLogoVisibility: true };
    const { container } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              toggles={toggles}
              bottomLogo="test-bottom-logo.png"
              bottomLogoScale={1.5}
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    const bottomLogoImg = container.querySelector(
      'img[alt="bottomLogo"]',
    ) as HTMLElement;
    // bottomLogoHeight = 32 * 1.5 = 48
    expect(bottomLogoImg?.style.height).toBe('48px');
  });
  test('replaces {date} placeholder in title with formatted date when layerDate provided', () => {
    const { getByText } = render(
      <Provider store={store}>
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              titleText="Test Title - {date}"
              layerDate="2024-09-30"
            />
          </ThemeProvider>
        </StyledEngineProvider>
      </Provider>,
    );
    // LTR isolates around the date are invisible but break a plain text match.
    expect(
      getByText((_, node) => {
        if (!node || node.children.length > 0) {
          return false;
        }
        return (
          (node.textContent ?? '').replace(/[\u2066\u2069]/g, '') ===
          'Test Title - 30-Sep-2024'
        );
      }),
    ).toBeInTheDocument();
  });

  describe('publication date across timezones', () => {
    // 21 Dec 2026, 09:00 in New Zealand (UTC+13) is still 20 Dec in UTC.
    // The publication date is the user's local day.
    afterEach(() => {
      timezoneMock.unregister();
      jest.setSystemTime(new Date('2024-12-01'));
    });

    test.each([
      ['UTC', Date.UTC(2026, 11, 21, 12), '21-Dec-2026'],
      ['Etc/GMT-13', Date.UTC(2026, 11, 20, 20), '21-Dec-2026'],
      ['Etc/GMT-14', Date.UTC(2026, 11, 20, 11), '21-Dec-2026'],
      ['US/Pacific', Date.UTC(2026, 11, 22, 7), '21-Dec-2026'],
    ] as const)('shows the local day in %s', (timezone, now, expected) => {
      jest.setSystemTime(now);
      if (timezone !== 'UTC') {
        timezoneMock.register(timezone);
      }
      const { getByText } = render(
        <Provider store={store}>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout {...defaultProps} />
          </ThemeProvider>
        </Provider>,
      );
      expect(
        getByText(new RegExp(`Publication date: \u2066?${expected}`)),
      ).toBeInTheDocument();
    });

    test('uses publicationTimeZone when given (server-side batch export)', () => {
      // Server clock is UTC (20 Dec); the requester is in New Zealand (21 Dec).
      jest.setSystemTime(Date.UTC(2026, 11, 20, 20));
      const { getByText } = render(
        <Provider store={store}>
          <ThemeProvider theme={muiTheme}>
            <MapExportLayout
              {...defaultProps}
              publicationTimeZone="Pacific/Auckland"
            />
          </ThemeProvider>
        </Provider>,
      );
      expect(
        getByText(/Publication date: \u2066?21-Dec-2026/),
      ).toBeInTheDocument();
    });
  });
});
