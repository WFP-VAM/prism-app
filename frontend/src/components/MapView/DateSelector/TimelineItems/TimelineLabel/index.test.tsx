import { render } from '@testing-library/react';

import TimelineLabel, { TimelineLabelProps } from '.';

test('TimelineLabel renders as expected', () => {
  // Arrange
  const props: Omit<TimelineLabelProps, 'classes'> = {
    locale: 'fr',
    date: {
      value: 1640883600000,
      label: '31 Dec 2021',
      month: 'Dec 2021',
      isFirstDay: true,
      date: '2021-12-31',
    },
    showDraggingCursor: false,
  };

  // Act
  const { container } = render(<TimelineLabel {...props} />);

  // Assert
  expect(container).toMatchSnapshot();
});

test('TimelineLabel shows the year in January for non-English locales', () => {
  const { container } = render(
    <TimelineLabel
      locale="fr"
      date={{
        value: Date.UTC(2022, 0, 1, 12),
        label: '1 janv. 2022',
        month: 'JANV. 2022',
        isFirstDay: true,
        date: '2022-01-01',
      }}
      showDraggingCursor={false}
    />,
  );

  expect(container.textContent).toBe('janv. 2022');
});
