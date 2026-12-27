import { mapMonsters, MONSTER_KEY, MONSTER_SCHEMA, MONSTER_TABLE } from './monsterMapper';
import type { RawMonster } from './monsterMapper';
import { monsterSets } from './monsterSets';
import { SetCatalog } from './SetCatalog';
import type { CatalogConfig } from './SetCatalog';

const config: CatalogConfig<RawMonster> =
    {noun: 'monster'
    ,sets: monsterSets
    ,table: MONSTER_TABLE
    ,keyParam: MONSTER_KEY
    ,schema: MONSTER_SCHEMA
    ,metaFields: ['collection', 'session']
    ,keyOf: monster => monster.name
    ,mapItems: mapMonsters
    };

export const MonsterSetCatalog = () =>
    <SetCatalog config={config} />;
