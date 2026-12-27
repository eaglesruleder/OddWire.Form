import { mapSpells, SPELL_KEY, SPELL_SCHEMA, SPELL_TABLE, spellKey } from './spellMapper';
import type { RawSpell } from './spellMapper';
import { spellSets } from './spellSets';
import { SetCatalog } from './SetCatalog';
import type { CatalogConfig } from './SetCatalog';

const config: CatalogConfig<RawSpell> =
    {noun: 'spell'
    ,sets: spellSets
    ,table: SPELL_TABLE
    ,keyParam: SPELL_KEY
    ,schema: SPELL_SCHEMA
    ,metaFields: ['collection']
    ,keyOf: spellKey
    ,mapItems: mapSpells
    };

export const SpellSetCatalog = () =>
    <SetCatalog config={config} />;
