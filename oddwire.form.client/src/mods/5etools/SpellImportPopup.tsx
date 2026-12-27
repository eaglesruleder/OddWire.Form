import { ControlPopup } from '../../_components/controllist/controls/layout';

import { SpellSetCatalog } from './SpellSetCatalog';

export const SpellImportPopup = () =>
    <ControlPopup
        param="importSpells"
        label="5e Spells"
        triggerVariant="outline-primary"
        triggerWrapperClassName="m-0"
        content={<SpellSetCatalog />}
    />;
