// Builds the spell-card fold template from the monster-card art, then packs the installable spell-card.zip.
// Front (bottom half): name banner + six labelled stat panels. Back (top half, rotated 180): plain frame for the description.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import JSZip from 'jszip';
import { clip, degrees, endPath, PDFDocument, popGraphicsState, pushGraphicsState, rectangle, rgb, StandardFonts } from 'pdf-lib';

const here = path.dirname(fileURLToPath(import.meta.url));
const formsRoot = path.resolve(here, '../src/mods/5etools/forms');
const artRoot = path.join(formsRoot, 'monster-card/export/pdf');
const cardRoot = path.join(formsRoot, 'spell-card');
const templatePath = path.join(cardRoot, 'export/pdf/template.pdf');

const TEMPLATE_DATE = new Date('2026-01-01T00:00:00Z');   // fixed, so an unchanged rebuild is byte-identical

// Intent: the grey brush panel lifted out of template_stats.png (top-left pixel origin)
const PANEL = { x: 683, y: 738, w: 324, h: 112 };
const PANEL_SIZE = { w: 455, h: 105 };
const COLUMNS = [65, 535];
const LABELS =
    [{ y: 1058, labels: ['CASTING TIME', 'RANGE'] }
    ,{ y: 903, labels: ['COMPONENTS', 'DURATION'] }
    ,{ y: 748, labels: ['ATTACK / SAVE', 'DAMAGE / HEALING'] }
    ];

const template = await buildTemplate();
await mkdir(path.dirname(templatePath), { recursive: true });
await writeFile(templatePath, template);

const zip = new JSZip();
for (const file of ['form.json', 'manifest.json', 'models/spell.global.json'])
    zip.file(file, await readFile(path.join(cardRoot, file)), { date: TEMPLATE_DATE, createFolders: false });
zip.file('export/pdf/template.pdf', template, { date: TEMPLATE_DATE, createFolders: false });
await writeFile(`${cardRoot}.zip`, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

console.log(`Wrote ${templatePath}`);
console.log(`Wrote ${cardRoot}.zip`);

async function buildTemplate()
{
    const pdf = await PDFDocument.create();
    pdf.setCreationDate(TEMPLATE_DATE);
    pdf.setModificationDate(TEMPLATE_DATE);

    const cover = await pdf.embedPng(await readFile(path.join(artRoot, 'template_cover.png')));
    const frame = await pdf.embedPng(await readFile(path.join(artRoot, 'tempalte_page.png')));
    const stats = await pdf.embedPng(await readFile(path.join(artRoot, 'template_stats.png')));
    const font = await pdf.embedFont(StandardFonts.HelveticaBold);

    const { width, height } = cover;
    const page = pdf.addPage([width, height * 2]);

    page.drawImage(cover, { x: 0, y: 0, width, height });
    page.drawImage(frame, { x: width, y: height * 2, width, height, rotate: degrees(180) });

    for (const row of LABELS)
        row.labels.forEach((label, column) =>
        {
            const x = COLUMNS[column];
            drawPanel(page, stats, x, row.y);
            page.drawText(label, { x: x + 20, y: row.y + PANEL_SIZE.h + 6, size: 22, font, color: rgb(0.25, 0.25, 0.25) });
        });

    return pdf.save();
}

function drawPanel(page, art, x, y)
{
    const scaleX = PANEL_SIZE.w / PANEL.w;
    const scaleY = PANEL_SIZE.h / PANEL.h;

    page.pushOperators(pushGraphicsState(), rectangle(x, y, PANEL_SIZE.w, PANEL_SIZE.h), clip(), endPath());
    page.drawImage(art, {
        x: x - PANEL.x * scaleX,
        y: y - (art.height - PANEL.y - PANEL.h) * scaleY,
        width: art.width * scaleX,
        height: art.height * scaleY,
        });
    page.pushOperators(popGraphicsState());
}
