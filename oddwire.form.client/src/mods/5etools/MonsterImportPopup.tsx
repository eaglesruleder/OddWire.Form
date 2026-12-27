import { ControlPopup } from '../../_components/controllist/controls/layout';

import { MonsterSetCatalog } from './MonsterSetCatalog';

export const MonsterImportPopup = () =>
    <ControlPopup
        param="importMonsters"
        label="5e Monsters"
        triggerVariant="outline-primary"
        triggerWrapperClassName="m-0"
        content={<MonsterSetCatalog />}
    />;
