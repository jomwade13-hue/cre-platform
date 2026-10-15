/**
 * Transwestern-branded PowerPoint report engine — styled after the
 * Transwestern Market Survey reference deck:
 *   · Navy frame (#1D243D) with inset cream canvas (#FAF8F5), soft corners
 *   · Serif display titles (Austin News Deck) with a blue eyebrow line
 *   · Blue numbered circles, navy table headers, warm zebra rows
 *   · Navy cover/back-cover with light logo, serif headline, contact block
 */
import PptxGenJS from 'pptxgenjs';

export const TW = {
  navy: '1D243D',
  navyPanel: '27304F',
  cream: 'FAF8F5',
  blue: '398BE4',
  lightBlue: '86CFE0',
  sand: 'E4DCCA',
  zebra: 'F1EEE6',
  slate: '6A8091',
  white: 'FFFFFF',
  font: 'Archivo',
  serif: 'Austin News Deck Roman',
} as const;

export interface ReportColumn {
  key: string;
  label: string;
  /** width in inches (pre-scaling) */
  w: number;
  align?: 'left' | 'center' | 'right';
}

export interface ReportRow {
  logo?: string;
  cells: Record<string, string>;
}

export interface GridSection {
  title: string;
  subtitle?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}

export interface StatTile { label: string; value: string }

const PAGE_W = 13.33;
const PAGE_H = 7.5;
const FRAME = 0.14;          // navy frame thickness
const M = 0.62;              // content margin inside the cream canvas
const ROW_H = 0.52;
const HEAD_H = 0.4;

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

export async function loadTwLogo(): Promise<string | null> {
  return fetchDataUrl('/transwestern-logo-primary.png');
}
async function loadTwLogoLight(): Promise<string | null> {
  return (await fetchDataUrl('/transwestern-logo.png')) ?? (await fetchDataUrl('/transwestern-logo-primary.png'));
}

/** Navy page + inset cream canvas with softly rounded corners (reference frame). */
function creamCanvas(pptx: PptxGenJS) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  s.addShape('roundRect', { x: FRAME, y: FRAME, w: PAGE_W - FRAME * 2, h: PAGE_H - FRAME * 2, rectRadius: 0.14, fill: { color: TW.cream } });
  return s;
}

/** Eyebrow + serif title + footer shared by every content page. */
function pageChrome(s: PptxGenJS.Slide, eyebrow: string, title: string, footerLeft: string, pageLabel: string) {
  s.addText(eyebrow, { x: M, y: 0.42, w: PAGE_W - M * 2, h: 0.3, fontFace: TW.font, fontSize: 11, bold: true, color: TW.blue });
  s.addText(title, { x: M, y: 0.72, w: PAGE_W - M * 2, h: 0.72, fontFace: TW.serif, fontSize: 30, color: TW.navy });
  s.addText(footerLeft, { x: M, y: PAGE_H - 0.52, w: 8, h: 0.3, fontFace: TW.font, fontSize: 8.5, color: TW.slate });
  s.addText(pageLabel, { x: PAGE_W - M - 1, y: PAGE_H - 0.52, w: 1, h: 0.3, align: 'right', fontFace: TW.font, fontSize: 8.5, color: TW.slate });
}

function addCover(pptx: PptxGenJS, title: string, subtitle: string, twLight: string | null, portfolioLogo?: string) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  s.addShape('roundRect', { x: FRAME, y: FRAME, w: PAGE_W - FRAME * 2, h: PAGE_H - FRAME * 2, rectRadius: 0.16, fill: { color: TW.navyPanel } });
  if (twLight) {
    s.addImage({ data: twLight, x: 0.85, y: 0.8, w: 2.75, h: 0.42, sizing: { type: 'contain', w: 2.75, h: 0.42 } });
  } else {
    s.addText('Transwestern', { x: 0.85, y: 0.8, w: 4, h: 0.45, fontFace: TW.serif, fontSize: 20, color: TW.cream });
  }
  // Big serif headline, left-aligned like the reference panel
  s.addText(title, {
    x: 0.82, y: 2.35, w: 8.6, h: 2.1, fontFace: TW.serif, fontSize: 54, color: TW.cream,
    align: 'left', valign: 'top', lineSpacing: 60,
  });
  s.addText(subtitle.toUpperCase(), {
    x: 0.85, y: 4.55, w: 9, h: 0.4, fontFace: TW.font, fontSize: 12.5, bold: true, color: TW.blue, charSpacing: 2,
  });
  // Divider + portfolio logo (client mark), as on the reference cover
  s.addShape('line', { x: 0.85, y: 5.45, w: 5.2, h: 0, line: { color: '3A4466', width: 1 } });
  if (portfolioLogo) {
    s.addShape('roundRect', { x: 0.85, y: 5.75, w: 2.0, h: 0.95, rectRadius: 0.08, fill: { color: TW.white } });
    s.addImage({ data: portfolioLogo, x: 0.98, y: 5.86, w: 1.74, h: 0.73, sizing: { type: 'contain', w: 1.74, h: 0.73 } });
  }
  s.addText(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), {
    x: PAGE_W - 4.2, y: PAGE_H - 0.95, w: 3.5, h: 0.35, align: 'right', fontFace: TW.font, fontSize: 10, color: TW.slate,
  });
}

function addBackCover(pptx: PptxGenJS, twLight: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  s.addShape('roundRect', { x: FRAME, y: FRAME, w: PAGE_W - FRAME * 2, h: PAGE_H - FRAME * 2, rectRadius: 0.16, fill: { color: TW.navyPanel } });
  if (twLight) s.addImage({ data: twLight, x: 0.85, y: 0.85, w: 2.75, h: 0.42, sizing: { type: 'contain', w: 2.75, h: 0.42 } });
  s.addText('We own\nthe outcome.', {
    x: 0.85, y: 2.6, w: 5.4, h: 1.9, fontFace: TW.serif, fontSize: 40, color: TW.blue, valign: 'top', lineSpacing: 46,
  });
  // Vertical rule + contact block, as on the reference back cover
  s.addShape('line', { x: 7.3, y: 2.4, w: 0, h: 2.6, line: { color: '3A4466', width: 1 } });
  s.addText([
    { text: 'Jordan Wade', options: { fontFace: TW.font, fontSize: 13, bold: true, color: TW.cream, breakLine: true } },
    { text: 'Managing Director, Transwestern', options: { fontFace: TW.font, fontSize: 10, color: TW.lightBlue, breakLine: true } },
    { text: 'jordan.wade@transwestern.com', options: { fontFace: TW.font, fontSize: 10, color: TW.blue } },
  ], { x: 7.65, y: 3.1, w: 4.6, h: 1.2, valign: 'top' });
  s.addText('Confidential — prepared by Transwestern', {
    x: 0, y: PAGE_H - 0.8, w: PAGE_W, h: 0.35, align: 'center', fontFace: TW.font, fontSize: 9, color: TW.slate,
  });
}

function addSectionGrid(pptx: PptxGenJS, section: GridSection, reportTitle: string, footerLeft: string) {
  const { columns, rows } = section;
  const totalW = columns.reduce((a, c) => a + c.w, 0);
  const scale = (PAGE_W - M * 2) / totalW;
  const cols = columns.map(c => ({ ...c, w: c.w * scale }));
  const topY = 1.62;
  const rowsPerSlide = Math.max(1, Math.floor((PAGE_H - topY - HEAD_H - 0.62) / ROW_H));
  const pages = Math.max(1, Math.ceil(rows.length / rowsPerSlide));

  for (let pg = 0; pg < pages; pg++) {
    const s = creamCanvas(pptx);
    pageChrome(s, reportTitle.toUpperCase(), section.title, footerLeft, `${pg + 1} / ${pages}`);

    // Navy header band with soft top corners
    s.addShape('roundRect', { x: M, y: topY, w: PAGE_W - M * 2, h: HEAD_H, rectRadius: 0.05, fill: { color: TW.navy } });
    let cx = M;
    cols.forEach(c => {
      s.addText(c.label, { x: cx + 0.05, y: topY, w: c.w - 0.1, h: HEAD_H, fontFace: TW.font, fontSize: 9.5, bold: true, color: TW.white, align: c.align ?? 'left', valign: 'middle' });
      cx += c.w;
    });

    const slice = rows.slice(pg * rowsPerSlide, (pg + 1) * rowsPerSlide);
    slice.forEach((row, ri) => {
      const y = topY + HEAD_H + ri * ROW_H;
      if (ri % 2 === 1) s.addShape('rect', { x: M, y, w: PAGE_W - M * 2, h: ROW_H, fill: { color: TW.zebra } });
      s.addShape('line', { x: M, y: y + ROW_H, w: PAGE_W - M * 2, h: 0, line: { color: TW.sand, width: 0.75 } });
      let x = M;
      cols.forEach(c => {
        if (c.key === 'num') {
          // Blue numbered circle, reference-style
          const d = 0.27;
          s.addShape('ellipse', { x: x + (c.w - d) / 2, y: y + (ROW_H - d) / 2, w: d, h: d, fill: { color: TW.blue } });
          s.addText(String(row.cells.num ?? '').replace('#', ''), { x: x + (c.w - d) / 2 - 0.05, y: y + (ROW_H - d) / 2 - 0.028, w: d + 0.1, h: d + 0.06, align: 'center', valign: 'middle', fontFace: TW.font, fontSize: 9, bold: true, color: TW.white });
        } else if (c.key === 'logo') {
          if (row.logo) {
            const boxW = Math.min(c.w - 0.14, 0.82);
            const boxH = ROW_H - 0.14;
            s.addImage({ data: row.logo, x: x + (c.w - boxW) / 2, y: y + 0.07, w: boxW, h: boxH, sizing: { type: 'contain', w: boxW, h: boxH } });
          }
        } else if (c.key === 'comment') {
          s.addShape('roundRect', { x: x + 0.05, y: y + 0.08, w: c.w - 0.1, h: ROW_H - 0.16, rectRadius: 0.04, fill: { color: TW.white }, line: { color: TW.sand, width: 0.75 } });
        } else {
          const v = row.cells[c.key] ?? '';
          const long = c.key === 'lastNote' || c.key === 'summary' || c.key === 'criticalItems';
          s.addText(String(v), {
            x: x + 0.05, y, w: c.w - 0.1, h: ROW_H,
            fontFace: TW.font, fontSize: long ? 7.5 : 9.5, color: TW.navy,
            align: c.align ?? 'left', valign: 'middle', fit: 'shrink',
          });
        }
        x += c.w;
      });
    });
  }
}

function addStatsSlide(pptx: PptxGenJS, title: string, stats: StatTile[], reportTitle: string, footerLeft: string) {
  const s = creamCanvas(pptx);
  pageChrome(s, reportTitle.toUpperCase(), title, footerLeft, '');
  const perRow = 4;
  const gap = 0.28;
  const tileW = (PAGE_W - M * 2 - gap * (perRow - 1)) / perRow;
  const tileH = 1.6;
  stats.forEach((st, i) => {
    const r = Math.floor(i / perRow), c = i % perRow;
    const x = M + c * (tileW + gap);
    const y = 1.8 + r * (tileH + gap);
    s.addShape('roundRect', { x, y, w: tileW, h: tileH, rectRadius: 0.07, fill: { color: TW.white }, line: { color: TW.sand, width: 1 } });
    s.addShape('rect', { x: x + 0.14, y: y + 0.2, w: 0.42, h: 0.045, fill: { color: TW.blue } });
    s.addText(st.label.toUpperCase(), { x: x + 0.14, y: y + 0.32, w: tileW - 0.28, h: 0.46, fontFace: TW.font, fontSize: 9, bold: true, color: TW.slate, charSpacing: 1 });
    s.addText(st.value, { x: x + 0.14, y: y + 0.76, w: tileW - 0.28, h: 0.7, fontFace: TW.serif, fontSize: 25, color: TW.navy, fit: 'shrink' });
  });
}

function addBulletsSlide(pptx: PptxGenJS, title: string, bullets: string[], reportTitle: string, footerLeft: string) {
  const s = creamCanvas(pptx);
  pageChrome(s, reportTitle.toUpperCase(), title, footerLeft, '');
  const items = bullets.length ? bullets : ['', '', '', '', ''];
  items.forEach((b, i) => {
    const y = 1.9 + i * 0.85;
    const d = 0.3;
    s.addShape('ellipse', { x: M, y: y + 0.08, w: d, h: d, fill: { color: TW.blue } });
    s.addText(String(i + 1), { x: M - 0.05, y: y + 0.05, w: d + 0.1, h: d + 0.06, align: 'center', valign: 'middle', fontFace: TW.font, fontSize: 10, bold: true, color: TW.white });
    if (b) {
      s.addText(b, { x: M + 0.5, y, w: PAGE_W - M * 2 - 0.5, h: 0.6, fontFace: TW.font, fontSize: 13, color: TW.navy, valign: 'middle' });
    } else {
      s.addShape('line', { x: M + 0.5, y: y + 0.4, w: PAGE_W - M * 2 - 1.2, h: 0, line: { color: TW.sand, width: 1 } });
    }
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

export async function generateTwReport(spec: TwReportSpec): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'TW_WIDE', width: PAGE_W, height: PAGE_H });
  pptx.layout = 'TW_WIDE';
  pptx.author = 'Transwestern';
  pptx.company = 'Transwestern';
  pptx.title = spec.coverTitle;
  const twLight = await loadTwLogoLight();
  const footerLeft = `Transwestern  |  ${spec.coverTitle}  |  ${spec.coverSubtitle}`;

  if (spec.includeCover !== false) addCover(pptx, spec.coverTitle, spec.coverSubtitle, twLight, spec.portfolioLogo);
  if (spec.stats) addStatsSlide(pptx, spec.stats.title, spec.stats.tiles, spec.coverTitle, footerLeft);
  spec.sections.forEach(sec => addSectionGrid(pptx, sec, spec.coverTitle, footerLeft));
  if (spec.bullets) addBulletsSlide(pptx, spec.bullets.title, spec.bullets.items, spec.coverTitle, footerLeft);
  if (spec.includeBackCover !== false) addBackCover(pptx, twLight);

  await pptx.writeFile({ fileName: spec.fileName });
}
