import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { FormContext, formStore } from './FormContext';
import { InstanceContext, instanceStore } from './InstanceContext';
import { LookupContext, lookupStore } from './LookupContext';
import { ModelContext, modelStore } from './ModelContext';
import { packageResourceStore } from './PackageResourceStore';
import { PdfTemplateContext, pdfTemplateStore } from './PdfTemplateContext';
import { FormImageContext, formImageStore } from './FormImageContext';
import { StripLayout } from '../_components/layout';

export function ContextsProvider({ children }: { children: ReactNode })
{
    const [initialised, setInitialised] = useState(formStore.initialised && instanceStore.initialised && packageResourceStore.initialised && lookupStore.initialised && modelStore.initialised && pdfTemplateStore.initialised && formImageStore.initialised);

    useEffect(() =>
    {
        let active = true;

        // Intent: forms first — instance display projection reads the form index
        (async () =>
        {
            await packageResourceStore.initialise();
            await lookupStore.initialise();
            await modelStore.initialise();
            await formImageStore.initialise();
            await formStore.initialise();
            await instanceStore.initialise();
            await pdfTemplateStore.initialise();

            if (active)
                setInitialised(true);
        })();

        return () => { active = false; };
    }, []);

    if (!initialised)
        return (
            <StripLayout title="OddWire Forms">
                <div className="center">Initialising…</div>
            </StripLayout>
            );

    return (
        <FormContext.Provider value={formStore}>
            <InstanceContext.Provider value={instanceStore}>
                <LookupContext.Provider value={lookupStore}>
                    <ModelContext.Provider value={modelStore}>
                        <PdfTemplateContext.Provider value={pdfTemplateStore}>
                            <FormImageContext.Provider value={formImageStore}>
                                {children}
                            </FormImageContext.Provider>
                        </PdfTemplateContext.Provider>
                    </ModelContext.Provider>
                </LookupContext.Provider>
            </InstanceContext.Provider>
        </FormContext.Provider>
        );
}
