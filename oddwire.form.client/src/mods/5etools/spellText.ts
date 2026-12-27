// Intent: the 5etools entry shapes that occur in spell text; anything else falls back to its nested entries
export type SpellEntry = string |
    {type?: string
    ,name?: string
    ,by?: string
    ,caption?: string
    ,entry?: SpellEntry
    ,entries?: SpellEntry[]
    ,items?: SpellEntry[]
    ,colLabels?: string[]
    ,rows?: (TableCell[] | { row: TableCell[] })[]
    };

type TableCell = SpellEntry | { type: 'cell'; roll?: { exact?: number; min?: number; max?: number } };

// Intent: paragraphs separate with a blank line; list items and table rows stay tight inside their own block
export function entriesToText(entries: SpellEntry[] | undefined): string
{
    return (entries ?? [])
        .map(entryToText)
        .filter(Boolean)
        .join('\n\n');
}

function entryToText(entry: SpellEntry): string
{
    if (typeof entry === 'string')
        return deTag(entry);

    switch (entry.type)
    {
        case 'list':
            return (entry.items ?? []).map(item => `• ${entryToText(item)}`).join('\n');

        case 'table':
            return tableToText(entry);

        case 'quote':
            return `"${entriesToText(entry.entries)}"${entry.by ? ` - ${deTag(entry.by)}` : ''}`;

        default:
        {
            const name = deTag(entry.name ?? '');
            const heading = name ? `${name}${/[.:!?]$/.test(name) ? '' : '.'} ` : '';
            const body = entry.entry ? entryToText(entry.entry) : entriesToText(entry.entries ?? entry.items);

            return `${heading}${body}`.trim();
        }
    }
}

function tableToText(table: Exclude<SpellEntry, string>): string
{
    const rows = (table.rows ?? []).map(row => (Array.isArray(row) ? row : row.row).map(cellToText).join(' | '));

    return [deTag(table.caption ?? ''), (table.colLabels ?? []).map(deTag).join(' | '), ...rows]
        .filter(Boolean)
        .join('\n');
}

function cellToText(cell: TableCell): string
{
    if (typeof cell === 'string' || !('roll' in cell))
        return entryToText(cell as SpellEntry);

    const { exact, min, max } = cell.roll ?? {};
    return exact != null ? String(exact) : `${min}-${max}`;
}

// Intent: {@tag a|b|c} markup -> the text 5etools itself would display. Innermost first, so nested tags unwrap.
// The PDF export font is WinAnsi-only, hence the typographic minus is normalised too.
export function deTag(input: string): string
{
    let text = input;
    let prior;

    do
    {
        prior = text;
        text = text.replace(/\{@(\w+)\s*([^{}]*)\}/g, (_match, tag: string, content: string) => tagText(tag, content.split('|')));
    }
    while (text !== prior);

    return text.replaceAll('\u2212', '-');
}

function tagText(tag: string, parts: string[]): string
{
    const [first, second, third, , fifth] = parts;

    switch (tag)
    {
        case 'scaledamage':
        case 'scaledice':   return third || first;
        case 'dice':
        case 'damage':
        case 'd20':         return second || first;
        case 'chance':      return second || `${first} percent`;
        case 'dc':          return `DC ${first}`;
        case 'hit':         return /^[+-]/.test(first) ? first : `+${first}`;
        case 'quickref':    return fifth || first;
        case 'b':
        case 'i':
        case 'note':
        case 'filter':
        case 'book':
        case 'adventure':
        case 'area':
        case 'classFeature': return first;
        default:            return third || first.replace(/ \[[^\]]*\]$/, '');   // name|source|display
    }
}
