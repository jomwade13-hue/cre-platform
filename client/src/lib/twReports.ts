/**
 * Transwestern-branded PowerPoint report engine.
 * --------------------------------------------------------------------
 * Generates .pptx reports client-side (pptxgenjs) using the official
 * Transwestern theme extracted from the 16x9 corporate template:
 *   Navy #1D243D · Warm white #FAF8F5 · TW Blue #398BE4
 *   Light blue #86CFE0 · Sand #E4DCCA · Slate #6A8091 · Font: Archivo
 * Every standard report shares the same cover, grid and footer language
 * so the whole family looks consistent.
 */
import PptxGenJS from 'pptxgenjs';

export const TW = {
  navy: '1D243D',
  cream: 'FAF8F5',
  blue: '398BE4',
  lightBlue: '86CFE0',
  sand: 'E4DCCA',
  tan: 'DCBDA6',
  slate: '6A8091',
  white: 'FFFFFF',
  font: 'Archivo',
} as const;

export interface ReportColumn {
  key: string;
  label: string;
  /** width in inches */
  w: number;
  align?: 'left' | 'center' | 'right';
}

export interface ReportRow {
  /** data URL of the school/property logo (uniform box, contain-fit) */
  logo?: string;
  cells: Record<string, string>;
}

export interface GridSection {
  title: string;
  subtitle?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}

const PAGE_W = 13.33; // 16:9 widescreen
const PAGE_H = 7.5;
const MARGIN = 0.55;
const ROW_H = 0.52;
const HEADER_BAND_H = 0.42;

function fetchDataUrl(url: string): Promise<string | null> {
  return fetch(url)
    .then(r => r.blob())
    .then(b => new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = rej;
      fr.readAsDataURL(b);
    }))
    .catch(() => null);
}

/** The Transwestern wordmark for covers/footers (best-effort). */
export async function loadTwLogo(): Promise<string | null> {
  return fetchDataUrl('/transwestern-logo-primary.png');
}

function addCover(pptx: PptxGenJS, title: string, subtitle: string, twLogo: string | null, portfolioLogo?: string) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  // Accent rule
  s.addShape('rect', { x: MARGIN, y: 3.72, w: 2.2, h: 0.045, fill: { color: TW.blue } });
  s.addText(title, {
    x: MARGIN, y: 2.5, w: PAGE_W - MARGIN * 2, h: 1.1,
    fontFace: TW.font, fontSize: 40, bold: true, color: TW.cream, align: 'left',
  });
  s.addText(subtitle, {
    x: MARGIN, y: 3.85, w: PAGE_W - MARGIN * 2, h: 0.5,
    fontFace: TW.font, fontSize: 16, color: TW.lightBlue, align: 'left',
  });
  if (twLogo) {
    s.addImage({ data: twLogo, x: MARGIN, y: 0.6, w: 2.6, h: 0.62, sizing: { type: 'contain', w: 2.6, h: 0.62 } });
  } else {
    s.addText('TRANSWESTERN', { x: MARGIN, y: 0.6, w: 4, h: 0.5, fontFace: TW.font, fontSize: 18, bold: true, color: TW.cream, charSpacing: 4 });
  }
  if (portfolioLogo) {
    s.addImage({ data: portfolioLogo, x: PAGE_W - MARGIN - 1.6, y: 0.55, w: 1.6, h: 0.75, sizing: { type: 'contain', w: 1.6, h: 0.75 } });
  }
  s.addText(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), {
    x: MARGIN, y: PAGE_H - 0.85, w: 5, h: 0.4, fontFace: TW.font, fontSize: 11, color: TW.slate,
  });
}

function addBackCover(pptx: PptxGenJS, twLogo: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  if (twLogo) {
    s.addImage({ data: twLogo, x: PAGE_W / 2 - 1.8, y: PAGE_H / 2 - 0.55, w: 3.6, h: 0.86, sizing: { type: 'contain', w: 3.6, h: 0.86 } });
  } else {
    s.addText('TRANSWESTERN', { x: 0, y: PAGE_H / 2 - 0.4, w: PAGE_W, h: 0.8, align: 'center', fontFace: TW.font, fontSize: 28, bold: true, color: TW.cream, charSpacing: 6 });
  }
  s.addText('Confidential — prepared by Transwestern', {
    x: 0, y: PAGE_H - 0.9, w: PAGE_W, h: 0.4, align: 'center', fontFace: TW.font, fontSize: 10, color: TW.slate,
  });
}

function addSectionGrid(pptx: PptxGenJS, section: GridSection, twLogo: string | null) {
  const { columns, rows } = section;
  const totalW = columns.reduce((s2, c) => s2 + c.w, 0);
  const scale = (PAGE_W - MARGIN * 2) / totalW;
  const cols = columns.map(c => ({ ...c, w: c.w * scale }));
  const rowsPerSlide = Math.max(1, Math.floor((PAGE_H - 1.35 - HEADER_BAND_H - 0.45) / ROW_H));
  const pages = Math.max(1, Math.ceil(rows.length / rowsPerSlide));

  for (let pg = 0; pg < pages; pg++) {
    const s = pptx.addSlide();
    s.background = { color: TW.cream };
    // Title band
    s.addText(section.title, { x: MARGIN, y: 0.32, w: PAGE_W - MARGIN * 2 - 2.8, h: 0.5, fontFace: TW.font, fontSize: 21, bold: true, color: TW.navy });
    if (section.subtitle) {
      s.addText(section.subtitle, { x: MARGIN, y: 0.78, w: PAGE_W - MARGIN * 2 - 2.8, h: 0.3, fontFace: TW.font, fontSize: 11, color: TW.slate });
    }
    if (twLogo) s.addImage({ data: twLogo, x: PAGE_W - MARGIN - 2.1, y: 0.38, w: 2.1, h: 0.5, sizing: { type: 'contain', w: 2.1, h: 0.5 } });
    s.addShape('rect', { x: MARGIN, y: 1.12, w: PAGE_W - MARGIN * 2, h: 0.03, fill: { color: TW.blue } });

    // Column header band
    const headY = 1.25;
    s.addShape('rect', { x: MARGIN, y: headY, w: PAGE_W - MARGIN * 2, h: HEADER_BAND_H, fill: { color: TW.navy } });
    let cx = MARGIN;
    cols.forEach(c => {
      s.addText(c.label, { x: cx + 0.04, y: headY, w: c.w - 0.08, h: HEADER_BAND_H, fontFace: TW.font, fontSize: 10, bold: true, color: TW.cream, align: c.align ?? 'left', valign: 'middle' });
      cx += c.w;
    });

    // Rows
    const slice = rows.slice(pg * rowsPerSlide, (pg + 1) * rowsPerSlide);
    slice.forEach((row, ri) => {
      const y = headY + HEADER_BAND_H + ri * ROW_H;
      if (ri % 2 === 1) s.addShape('rect', { x: MARGIN, y, w: PAGE_W - MARGIN * 2, h: ROW_H, fill: { color: 'F2EDE4' } });
      s.addShape('line', { x: MARGIN, y: y + ROW_H, w: PAGE_W - MARGIN * 2, h: 0, line: { color: TW.sand, width: 0.75 } });
      let x = MARGIN;
      cols.forEach(c => {
        if (c.key === 'logo') {
          if (row.logo) {
            const boxW = Math.min(c.w - 0.12, 0.85);
            const boxH = ROW_H - 0.12;
            s.addImage({ data: row.logo, x: x + (c.w - boxW) / 2, y: y + 0.06, w: boxW, h: boxH, sizing: { type: 'contain', w: boxW, h: boxH } });
          }
        } else if (c.key === 'comment') {
          // Intentionally blank, lightly ruled box for handwritten/typed notes
          s.addShape('rect', { x: x + 0.05, y: y + 0.07, w: c.w - 0.1, h: ROW_H - 0.14, fill: { color: TW.white }, line: { color: TW.sand, width: 0.75 } });
        } else {
          const v = row.cells[c.key] ?? '';
          const long = c.key === 'lastNote';
          s.addText(String(v), {
            x: x + 0.05, y, w: c.w - 0.1, h: ROW_H,
            fontFace: TW.font, fontSize: long ? 7.5 : 9.5, color: TW.navy,
            align: c.align ?? 'left', valign: 'middle', fit: 'shrink',
          });
        }
        x += c.w;
      });
    });

    s.addText(`${pg + 1} / ${pages}`, { x: PAGE_W - MARGIN - 1, y: PAGE_H - 0.45, w: 1, h: 0.3, align: 'right', fontFace: TW.font, fontSize: 9, color: TW.slate });
    s.addText('Transwestern — Confidential', { x: MARGIN, y: PAGE_H - 0.45, w: 4, h: 0.3, fontFace: TW.font, fontSize: 9, color: TW.slate });
  }
}

export interface StatTile { label: string; value: string }

function addStatsSlide(pptx: PptxGenJS, title: string, stats: StatTile[], twLogo: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.cream };
  s.addText(title, { x: MARGIN, y: 0.35, w: PAGE_W - MARGIN * 2, h: 0.55, fontFace: TW.font, fontSize: 22, bold: true, color: TW.navy });
  s.addShape('rect', { x: MARGIN, y: 1.0, w: PAGE_W - MARGIN * 2, h: 0.03, fill: { color: TW.blue } });
  if (twLogo) s.addImage({ data: twLogo, x: PAGE_W - MARGIN - 2.1, y: 0.38, w: 2.1, h: 0.5, sizing: { type: 'contain', w: 2.1, h: 0.5 } });
  const perRow = 4;
  const gap = 0.25;
  const tileW = (PAGE_W - MARGIN * 2 - gap * (perRow - 1)) / perRow;
  const tileH = 1.55;
  stats.forEach((st, i) => {
    const r = Math.floor(i / perRow), c = i % perRow;
    const x = MARGIN + c * (tileW + gap);
    const y = 1.45 + r * (tileH + gap);
    s.addShape('roundRect', { x, y, w: tileW, h: tileH, rectRadius: 0.06, fill: { color: TW.white }, line: { color: TW.sand, width: 1 } });
    s.addShape('rect', { x, y, w: 0.06, h: tileH, fill: { color: TW.blue } });
    s.addText(st.label.toUpperCase(), { x: x + 0.18, y: y + 0.14, w: tileW - 0.3, h: 0.48, fontFace: TW.font, fontSize: 9.5, color: TW.slate, charSpacing: 1 });
    s.addText(st.value, { x: x + 0.18, y: y + 0.62, w: tileW - 0.3, h: 0.7, fontFace: TW.font, fontSize: 24, bold: true, color: TW.navy, fit: 'shrink' });
  });
}

function addBulletsSlide(pptx: PptxGenJS, title: string, bullets: string[], twLogo: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.cream };
  s.addText(title, { x: MARGIN, y: 0.35, w: PAGE_W - MARGIN * 2, h: 0.55, fontFace: TW.font, fontSize: 22, bold: true, color: TW.navy });
  s.addShape('rect', { x: MARGIN, y: 1.0, w: PAGE_W - MARGIN * 2, h: 0.03, fill: { color: TW.blue } });
  if (twLogo) s.addImage({ data: twLogo, x: PAGE_W - MARGIN - 2.1, y: 0.38, w: 2.1, h: 0.5, sizing: { type: 'contain', w: 2.1, h: 0.5 } });
  s.addText(bullets.map(b => ({ text: b, options: { bullet: { color: TW.blue }, color: TW.navy, fontFace: TW.font, fontSize: 14, breakLine: true, paraSpaceAfter: 10 } })), {
    x: MARGIN + 0.1, y: 1.4, w: PAGE_W - MARGIN * 2 - 0.2, h: PAGE_H - 2.2, valign: 'top',
  });
}

export interface TwReportSpec {
  fileName: string;
  coverTitle: string;
  coverSubtitle: string;
  portfolioLogo?: string;
  sections: GridSection[];
  stats?: { title: string; tiles: StatTile[] };
  bullets?: { title: string; items: string[] };
  includeCover?: boolean;
  includeBackCover?: boolean;
}

/** Assemble and download a Transwestern-branded report. */
export async function generateTwReport(spec: TwReportSpec): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'TW_WIDE', width: PAGE_W, height: PAGE_H });
  pptx.layout = 'TW_WIDE';
  pptx.author = 'Transwestern';
  pptx.company = 'Transwestern';
  pptx.title = spec.coverTitle;
  const twLogo = await loadTwLogo();

  if (spec.includeCover !== false) addCover(pptx, spec.coverTitle, spec.coverSubtitle, twLogo, spec.portfolioLogo);
  if (spec.stats) addStatsSlide(pptx, spec.stats.title, spec.stats.tiles, twLogo);
  spec.sections.forEach(sec => addSectionGrid(pptx, sec, twLogo));
  if (spec.bullets) addBulletsSlide(pptx, spec.bullets.title, spec.bullets.items, twLogo);
  if (spec.includeBackCover !== false) addBackCover(pptx, twLogo);

  await pptx.writeFile({ fileName: spec.fileName });
}
