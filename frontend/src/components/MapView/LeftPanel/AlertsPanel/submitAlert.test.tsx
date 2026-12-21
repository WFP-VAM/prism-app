import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setSelectedBoundaries } from 'context/mapSelectionLayerStateSlice';
import { store } from 'context/store';
import { Provider } from 'react-redux';
import { fetchApiData } from 'utils/analysis-utils';

import AlertsPanel from '.';

// test/setupTests.ts stubs these; the form needs the real ones.
jest.unmock('@material-ui/core/Button/Button');
jest.unmock('@material-ui/core/TextField/TextField');
jest.unmock('@material-ui/core/Typography/Typography');
jest.mock('components/MapView/Layers/LayerDropdown', () => {
  const { createElement } = jest.requireActual('react');
  return ({ setValue }: { setValue: (id: string) => void }) =>
    createElement(
      'button',
      { type: 'button', onClick: () => setValue('test_layer') },
      'pick layer',
    );
});
jest.mock('components/MapView/Layers/BoundaryDropdown', () => () => null);
jest.mock('utils/analysis-utils', () => ({
  ...jest.requireActual('utils/analysis-utils'),
  fetchApiData: jest.fn(),
}));
jest.mock('utils/useBoundaryData', () => ({
  useBoundaryData: () => ({
    data: { type: 'FeatureCollection', features: [] },
  }),
}));
jest.mock('utils/adminAreaSelection', () => ({
  ...jest.requireActual('utils/adminAreaSelection'),
  resolveFeaturesForAdminCodes: () => [
    { type: 'Feature', properties: {}, geometry: null },
  ],
}));

test('asks the user to confirm the alert by email', async () => {
  (fetchApiData as jest.Mock).mockResolvedValue({
    status: 'pending_confirmation',
    detail: 'Check your email to confirm the alert.',
  });
  store.dispatch(setSelectedBoundaries(['MZ01'] as any));
  render(
    <Provider store={store}>
      <AlertsPanel />
    </Provider>,
  );

  fireEvent.click(screen.getByText('pick layer'));
  fireEvent.change(screen.getByLabelText('Above'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Email Address'), {
    target: { value: 'someone@example.org' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create Alert' }));

  await waitFor(() =>
    expect(store.getState().notificationState.notifications).toEqual([
      expect.objectContaining({
        message: 'Check your email to confirm the alert.',
        type: 'success',
      }),
    ]),
  );
});
