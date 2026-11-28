import { fireEvent, render, screen } from '@testing-library/react-native';

import '@/shared/i18n';
import { ZonePicker } from './ZonePicker';

describe('ZonePicker', () => {
  it('offers No zone and the six zones as radio chips, in court order', async () => {
    await render(<ZonePicker zone={null} onChange={jest.fn()} />);
    expect(screen.getAllByRole('radio').map((chip) => chip.props.accessibilityLabel)).toEqual([
      'No zone',
      'Paint',
      'Free throw',
      'Mid-range',
      'Corner 3',
      'Wing 3',
      'Top 3',
    ]);
  });

  it('marks only the chosen zone as selected', async () => {
    await render(<ZonePicker zone="mid_range" onChange={jest.fn()} />);
    expect(screen.getByRole('radio', { name: 'Mid-range' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'No zone' })).not.toBeSelected();
  });

  it('reports a new choice, and ignores a tap on the chip already chosen', async () => {
    const onChange = jest.fn();
    await render(<ZonePicker zone="paint" onChange={onChange} />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Paint' }));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Top 3' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'No zone' }));
    expect(onChange.mock.calls).toEqual([['top_three'], [null]]);
  });
});
