import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { InstanceEntity } from '../../../../_context/InstanceEntity';
import { ControlList } from '../../ControlList';
import type { ControlDef } from '../controlTypes';

const section = (disabled: boolean): ControlDef[] =>
    [{ type: 'collapsible', param: 'sec', label: 'Evening', disabled, controls: [{ type: 'text', param: 'info', label: 'Info' }] }];

it('opens when enabled and stays shut when disabled', () =>
{
    const instance = new InstanceEntity({ controls: [] });
    const view = render(<ControlList controls={section(false)} instance={instance} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Evening/ }));
    expect(screen.getByRole('textbox')).toBeVisible();

    view.rerender(<ControlList controls={section(true)} instance={instance} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Evening/ })).toBeDisabled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});
