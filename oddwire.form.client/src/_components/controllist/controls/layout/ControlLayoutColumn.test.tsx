import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { InstanceEntity } from '../../../../_context/InstanceEntity';
import { flattenInstance } from '../../../../export/flattenInstance';
import { ControlList } from '../../ControlList';
import { validateModel } from '../../models/resolveModel';
import type { ControlDef } from '../controlTypes';

const box = { '0': [{ x: 1, y: 2 }] };
const controls: ControlDef[] =
    [{ type: 'text', param: 'range', label: 'Range', cellClassName: 'lg-col-3' }
    ,{ type: 'layoutColumn', param: 'flags', label: 'Flags', cellClassName: 'lg-col-3', controls:
        [{ type: 'checkbox', param: 'ritual', label: 'Ritual' }
        ,{ type: 'checkbox', param: 'concentration', label: 'Concentration' }
        ,{ type: 'calc', param: 'summary', value: '{range}{ritual?" (ritual)":""}', pdf: box }
        ] }
    ];

it('stacks its controls in one grid cell without adding a header', () =>
{
    const onChange = vi.fn();
    render(<ControlList controls={controls} instance={new InstanceEntity({ controls: [] })} onChange={onChange} />);

    const [ritual, concentration] = screen.getAllByRole('checkbox');
    const cell = ritual.closest('.lg-col-3');
    expect(cell).toContainElement(concentration);
    expect(cell).not.toContainElement(screen.getByRole('textbox'));
    expect(screen.queryByText('Flags')).not.toBeInTheDocument();

    fireEvent.click(ritual);
    expect(onChange).toHaveBeenCalledWith(true, 'ritual');
});

it('hides every child when the column is hidden', () =>
{
    render(<ControlList controls={controls} instance={new InstanceEntity({ controls: [{ param: 'flags', hidden: true }] })} onChange={vi.fn()} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

it('exports children in the same flat scope, including templates and PDF boxes', () =>
{
    const instance = new InstanceEntity({ controls: [{ param: 'range', value: 'Self' }, { param: 'ritual', value: true }] });
    const { values, pdf } = flattenInstance({ formId: 'form', controls }, instance, {}, true);

    expect(values).toEqual({ range: 'Self', ritual: true, concentration: null, summary: 'Self (ritual)' });
    expect(pdf).toMatchObject([{ param: 'summary', value: 'Self (ritual)' }]);
});

it('is a valid layout inside models', () =>
{
    expect(() => validateModel({ modelId: 'm', controls })).not.toThrow();
    expect(() => validateModel({ modelId: 'm', controls: [{ type: 'layoutColumn', param: 'x' }] })).toThrow('requires a controls array');
});
