import type { CatalogSet } from './SetCatalog';
import type { RawSpell } from './spellMapper';
import { fetchUpstream } from './upstream';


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

const classIndexes = new Map<string | undefined, Promise<SpellClassIndex>>();

export type SpellSet = CatalogSet<RawSpell> & { load: (version?: string) => Promise<RawSpell[]> };

export const spellSets: SpellSet[] =
    Object.entries(SPELLS_INDEX).map(([source, file]) =>
        ({id: source
        ,source
        ,load: (version?: string) => loadSpells(file, version)
        }));

async function loadSpells(file: string, version?: string): Promise<RawSpell[]>
{
    const [payload, classes] = await Promise.all([
        fetchUpstream<{ spell?: RawSpell[] }>(`spells/${file}`, version),
        loadClassIndex(version)
    ]);

    return (payload.spell ?? []).map(spell => ({ ...spell, classes: classNames(spell, classes) }));
}

function loadClassIndex(version?: string): Promise<SpellClassIndex>
{
    const loading = classIndexes.get(version) ?? fetchUpstream<SpellClassIndex>('spells/sources.json', version).catch(error =>
    {
        classIndexes.delete(version);
        throw error;
    });
    classIndexes.set(version, loading);

    return loading;
}

// Intent: the WoW supplement tags hundreds of core spells with its own classes — only list those on WoW's own spells
function classNames(spell: RawSpell, index: SpellClassIndex): string[]
{
    const entry = index[spell.source]?.[spell.name];
    const refs = [...(entry?.class ?? []), ...(entry?.classVariant ?? [])]
        .filter(ref => ref.source !== 'WoW' || spell.source === 'WoW');

    return [...new Set(refs.map(ref => ref.name))].sort();
}
