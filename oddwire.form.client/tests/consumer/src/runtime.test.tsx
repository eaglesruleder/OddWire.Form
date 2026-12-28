import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { ControlForm } from 'oddwire.form.client';
import 'oddwire.form.client/styles.css';

import { db, form, instance, models } from './hostData';

it('renders and edits a form, table, model and instance that the host supplies', () =>
{
    const onChange = vi.fn();
    render(<ControlForm form={form} instance={instance} onChange={onChange} db={db} models={models} />);

    expect(screen.getByDisplayValue('Villager')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Guard')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Oakhurst')).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue('Villager'), { target: { value: 'Asha' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ controls: expect.arrayContaining([{ param: 'name', value: 'Asha' }]) }));
});
