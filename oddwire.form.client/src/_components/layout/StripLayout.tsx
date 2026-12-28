import type { ReactNode } from 'react';

type StripLayoutProps = {
    title: string;
    left?: ReactNode;
    leftAction?: () => void;
    right?: ReactNode;
    children: ReactNode;
    };

export function StripLayout({ title, left, leftAction, right, children }: StripLayoutProps)
{
    return (
        <>
            <header className="strip-header">
                <div className="strip-side">{slot(left, leftAction)}</div>
                <h1 className="strip-title">{title}</h1>
                <div className="strip-side end">{right}</div>
            </header>
            <main className="strip-main">{children}</main>
        </>
        );
}

function slot(icon: ReactNode, action?: () => void): ReactNode
{
    return icon && action
    ?   <button type="button" className="strip-btn" onClick={action}>{icon}</button>
    :   icon;
}
