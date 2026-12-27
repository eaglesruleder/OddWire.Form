import type { CatalogSet } from './SetCatalog';
import type { RawSpell } from './spellMapper';

const SPELLS_BASE_URL = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/master/data/spells';

// Intent: source code -> upstream spell file. Mirrors https://5e.tools/data/spells/index.json.
const SPELLS_INDEX: Record<string, string> =
    {AAG: 'spells-aag.json'
    ,AI: 'spells-ai.json'
    ,'AitFR-AVT': 'spells-aitfr-avt.json'
    ,AU: 'spells-au.json'
    ,BMT: 'spells-bmt.json'
    ,EFA: 'spells-efa.json'
    ,EGW: 'spells-egw.json'
    ,FTD: 'spells-ftd.json'
    ,FRHoF: 'spells-frhof.json'
    ,GGR: 'spells-ggr.json'
    ,IDRotF: 'spells-idrotf.json'
    ,LLK: 'spells-llk.json'
    ,PHB: 'spells-phb.json'
    ,SatO: 'spells-sato.json'
    ,SCC: 'spells-scc.json'
    ,TCE: 'spells-tce.json'
    ,WoW: 'spells-wow.json'
    ,XGE: 'spells-xge.json'
    ,XPHB: 'spells-xphb.json'
    };

type ClassRef = { name: string; source: string };

// Intent: spell files carry no class list — upstream keeps it in one side file: source -> spell name -> classes
type SpellClassIndex = Record<string, Record<string, { class?: ClassRef[]; classVariant?: ClassRef[] }>>;

let classIndex: Promise<SpellClassIndex> | undefined;

export const spellSets: CatalogSet<RawSpell>[] =
    Object.entries(SPELLS_INDEX).map(([source, file]) =>
        ({id: source
        ,source
        ,load: () => loadSpells(file)
        }));

async function loadSpells(file: string): Promise<RawSpell[]>
{
    const [payload, classes] = await Promise.all([
        download<{ spell?: RawSpell[] }>(file),
        loadClassIndex()
    ]);

    return (payload.spell ?? []).map(spell => ({ ...spell, classes: classNames(spell, classes) }));
}

function loadClassIndex(): Promise<SpellClassIndex>
{
    classIndex ??= download<SpellClassIndex>('sources.json').catch(error =>
    {
        classIndex = undefined;
        throw error;
    });

    return classIndex;
}

// Intent: the WoW supplement tags hundreds of core spells with its own classes — only list those on WoW's own spells
function classNames(spell: RawSpell, index: SpellClassIndex): string[]
{
    const entry = index[spell.source]?.[spell.name];
    const refs = [...(entry?.class ?? []), ...(entry?.classVariant ?? [])]
        .filter(ref => ref.source !== 'WoW' || spell.source === 'WoW');

    return [...new Set(refs.map(ref => ref.name))].sort();
}

async function download<T>(file: string): Promise<T>
{
    const response = await fetch(`${SPELLS_BASE_URL}/${file}`);

    if (!response.ok)
        throw new Error(`Could not download ${file} (${response.status})`);

    return await response.json() as T;
}
