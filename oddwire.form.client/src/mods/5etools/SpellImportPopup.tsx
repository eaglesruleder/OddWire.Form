import { ControlPopup } from '../../_components/controllist/controls/layout';

import { SpellSetCatalog } from './SpellSetCatalog';

export const SpellImportPopup = () =>
    <ControlPopup
        param="importSpells"
        label="5etools Spells"
        triggerVariant="outline-primary"
        triggerSize="sm"
        content={<SpellSetCatalog />}
    />;
