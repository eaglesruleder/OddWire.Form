import { useContext } from 'react';
import { FormContext, InstanceContext, PdfTemplateContext, FormImageContext, LookupContext } from '../../_context';
import { ModelContext } from '../../_context/ModelContext';
import type { FormPackageInstaller } from '../../_context/installFormPackage';

export function usePackageInstaller(): FormPackageInstaller
{
    const { saveForm, getForm, restoreForm } = useContext(FormContext);
    const { save: saveInstance, getInstance } = useContext(InstanceContext);
    const { saveTemplate } = useContext(PdfTemplateContext);
    const images = useContext(FormImageContext);
    const lookup = useContext(LookupContext);
    const models = useContext(ModelContext);
    return { saveForm, getForm, restoreForm, saveInstance, getInstance, saveTemplate, images, lookup, models };
}
