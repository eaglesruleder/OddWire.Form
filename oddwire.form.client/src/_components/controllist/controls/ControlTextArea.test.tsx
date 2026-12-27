import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { ControlTextArea } from './ControlTextArea';

it('puts the label on top by default and inline only when stacked is false', () =>
{
    const row = () => screen.getByRole('textbox').closest('.flex');
    const { rerender } = render(<ControlTextArea param="notes" label="Notes" />);
    expect(row()).toHaveClass('column');

    rerender(<ControlTextArea param="notes" label="Notes" stacked={false} />);
    expect(row()).not.toHaveClass('column');
});
