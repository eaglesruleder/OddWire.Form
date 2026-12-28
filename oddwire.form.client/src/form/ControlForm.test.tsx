import { fireEvent, render, screen } from '@testing-library/react';

import type { FormDefinition, FormInstance } from '../_context/types';
import { ControlForm } from './ControlForm';

const nameForm: FormDefinition = { formId: 'host-form', controls: [{ type: 'text', param: 'name', label: 'Name' }] };

const tabForm: FormDefinition =
    {formId: 'host-tabs'
    ,controls: [
        { type: 'tab', param: 'core', label: 'Core', controls: [{ type: 'text', param: 'name', label: 'Name' }] },
        { type: 'tab', param: 'lore', label: 'Lore', controls: [] }
        ]
    };

const named = (value: string): FormInstance => ({ instanceId: `host:${value}`, controls: [{ param: 'name', value }] });

it('shows a replacement snapshot read-only when the host takes no changes', () =>
{
    const first = named('First Villager');
    const view = render(<ControlForm form={nameForm} instance={first} />);

    expect(screen.getByText('First Villager')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    view.rerender(<ControlForm form={nameForm} instance={named('Second Villager')} />);

    expect(screen.getByText('Second Villager')).toBeInTheDocument();
    expect(screen.queryByText('First Villager')).not.toBeInTheDocument();
});

it('hands each edit to the host without changing the instance it was given', () =>
{
    const instance = named('Villager');
    const onChange = vi.fn();
    render(<ControlForm form={nameForm} instance={instance} onChange={onChange} />);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Guard' } });

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ instanceId: 'host:Villager', controls: [{ param: 'name', value: 'Guard' }] }));
    expect(screen.getByRole('textbox')).toHaveValue('Guard');
    expect(instance.controls).toEqual([{ param: 'name', value: 'Villager' }]);
});

it('offers image capture only when the host can store images', () =>
{
    const form: FormDefinition = { formId: 'host-image', controls: [{ type: 'image', param: 'photo', label: 'Photo' }] };
    const images = { saveImage: vi.fn(), getImage: vi.fn(), deleteImage: vi.fn(), imagesFor: vi.fn(), getObjectUrl: vi.fn(), revoke: vi.fn() };
    const instance: FormInstance = { instanceId: 'host:a', controls: [] };

    const view = render(<ControlForm form={form} instance={instance} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();

    view.rerender(<ControlForm form={form} instance={instance} onChange={vi.fn()} images={images} />);
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
});

it('prepends host root tabs without resetting the user choice when the snapshot changes', () =>
{
    const surface = (instance: FormInstance) =>
        <ControlForm form={tabForm} instance={instance} prependRootTabs={[{ param: 'game', label: 'Game', content: <div>Live Game</div> }]} defaultRootTab="game" />;
    const view = render(surface(named('First Villager')));

    expect(screen.getByText('Live Game')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Game', 'Core', 'Lore']);

    fireEvent.click(screen.getByRole('button', { name: 'Core' }));
    expect(screen.getByText('First Villager')).toBeInTheDocument();

    view.rerender(surface(named('Second Villager')));

    expect(screen.getByText('Second Villager')).toBeInTheDocument();
    expect(screen.queryByText('Live Game')).not.toBeInTheDocument();
});
