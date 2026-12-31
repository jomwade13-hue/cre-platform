// ── Transwestern Report Engine v4 ────────────────────────────────────────────
// Modeled on the hand-built Weekly Real Estate Report format, rebranded to the
// official Transwestern Visual Guidelines (Austin News headlines, Archivo body,
// TW Blue / Navy / Ivory palette with the Sky table treatment).
import PptxGenJS from 'pptxgenjs';

export const TW = {
  navy: '1D243D',
  navyDeep: '13192D',
  blue: '398BE4',
  ivory: 'FAF8F5',
  white: 'FFFFFF',
  sky: '86CFE0',
  mist: 'D4E8E8',
  sand: 'E4DCCA',
  sandLight: 'F2EDE1',
  steel: '6A8091',
  slate: '99B1C1',
  basalt: '374659',
  red: 'D22238',
  green: '66A47A',
} as const;

const HEAD = 'Austin News Deck';
const BODY = 'Archivo';
const PAGE_W = 13.33;
const PAGE_H = 7.5;

export interface ReportColumn { key: string; label: string; w: number; align?: 'left' | 'center' | 'right' }
export interface ReportRow { logo?: string; cells: Record<string, string> }
export interface GridSection { title: string; subtitle?: string; columns: ReportColumn[]; rows: ReportRow[] }
export interface StatTile { label: string; value: string }
export interface TwReportSpec {
  fileName: string;
  coverTitle: string;
  coverSubtitle?: string;
  portfolioLogo?: string;
  sections: GridSection[];
  stats?: { title: string; tiles: StatTile[] };
  bullets?: { title: string; items: string[] };
}

// ── asset helpers ─────────────────────────────────────────────────────────────
function fetchDataUrl(url: string): Promise<string | null> {
  return fetch(url)
    .then(r => (r.ok ? r.blob() : Promise.reject()))
    .then(b => new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = rej;
      fr.readAsDataURL(b);
    }))
    .catch(() => null);
}
export async function loadTwLogo(): Promise<string | null> { return fetchDataUrl('/transwestern-logo-primary.png'); }
async function loadTwLogoLight(): Promise<string | null> { return fetchDataUrl('/transwestern-logo.png'); }
async function loadCoverPhoto(): Promise<string | null> { return fetchDataUrl('/report-cover.jpg'); }

/** Measure a data-URL image so logos are always placed at their true aspect ratio. */
function measureImage(dataUrl: string): Promise<{ w: number; h: number } | null> {
  return new Promise(res => {
    try {
      const img = new Image();
      img.onload = () => res({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
      img.onerror = () => res(null);
      img.src = dataUrl;
    } catch { res(null); }
  });
}
/** Fit an image inside a box, centered, never distorted. */
async function fitImage(s: PptxGenJS.Slide, dataUrl: string, box: { x: number; y: number; w: number; h: number }) {
  const dim = await measureImage(dataUrl);
  if (!dim) { s.addImage({ data: dataUrl, x: box.x, y: box.y, w: box.w, h: box.h }); return; }
  const scale = Math.min(box.w / dim.w, box.h / dim.h);
  const w = dim.w * scale, h = dim.h * scale;
  s.addImage({ data: dataUrl, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h });
}

// ── shared chrome ─────────────────────────────────────────────────────────────
async function addBand(s: PptxGenJS.Slide, title: string, twLight: string | null, portfolioLogo?: string) {
  s.background = { color: TW.white };
  s.addShape('rect', { x: 0, y: 0, w: PAGE_W, h: 1.32, fill: { color: TW.navy } });
  if (twLight) await fitImage(s, twLight, { x: 0.5, y: 0.17, w: 1.5, h: 0.22 });
  s.addText(title, { x: 0.48, y: 0.42, w: 9.6, h: 0.78, fontFace: HEAD, fontSize: 26, color: TW.white, bold: false, valign: 'middle' });
  if (portfolioLogo) {
    s.addShape('roundRect', { x: 10.85, y: 0.24, w: 2.0, h: 0.84, fill: { color: TW.white }, rectRadius: 0.08, line: { color: TW.white } });
    await fitImage(s, portfolioLogo, { x: 11.0, y: 0.36, w: 1.7, h: 0.6 });
  }
}
function addFooter(s: PptxGenJS.Slide, left: string, page: number) {
  s.addText(`© ${new Date().getFullYear()} Transwestern | Confidential and Proprietary | ${left}`, {
    x: 0.48, y: PAGE_H - 0.34, w: 10.5, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel,
  });
  s.addText(String(page), { x: PAGE_W - 0.95, y: PAGE_H - 0.34, w: 0.5, h: 0.26, fontFace: BODY, fontSize: 8, color: TW.steel, align: 'right' });
}

// ── KPI chips (computed from the section's own rows) ─────────────────────────
function computeChips(section: GridSection): StatTile[] {
  const rows = section.rows;
  const chips: StatTile[] = [{ value: String(rows.length), label: section.title }];
  const has = (k: string) => section.columns.some(c => c.key === k);
  if (has('sqft')) {
    const sf = rows.reduce((t, r) => t + (parseInt((r.cells.sqft || '').replace(/[^0-9]/g, ''), 10) || 0), 0);
    if (sf > 0) chips.push({ value: `${sf.toLocaleString('en-US')} SF`, label: 'Total square footage' });
  }
  if (has('leaseEnd')) {
    const dates = rows.map(r => new Date(r.cells.leaseEnd || '')).filter(d => !isNaN(d.getTime()) && d.getTime() >= Date.now());
    if (dates.length) {
      const next = new Date(Math.min(...dates.map(d => d.getTime())));
      chips.push({ value: next.toLocaleDateString('en-US'), label: 'Next lease expiration' });
    }
  }
  const stageKey = has('stage') ? 'stage' : has('strategy') ? 'strategy' : null;
  if (stageKey) {
    const counts: Record<string, number> = {};
    rows.forEach(r => { const v = r.cells[stageKey]; if (v && v !== '—') counts[v] = (counts[v] || 0) + 1; });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (top) chips.push({ value: `${top[1]} of ${rows.length}`, label: `At ${top[0]}` });
  }
  return chips.slice(0, 4);
}
function addChips(s: PptxGenJS.Slide, chips: StatTile[], y: number) {
  const gap = 0.24;
  const w = (PAGE_W - 0.96 - gap * (chips.length - 1)) / chips.length;
  chips.forEach((c, i) => {
    const x = 0.48 + i * (w + gap);
    s.addShape('roundRect', { x, y, w, h: 0.78, fill: { color: TW.sandLight }, rectRadius: 0.06, line: { color: TW.sand } });
    s.addText(c.value, { x: x + 0.14, y: y + 0.08, w: w - 0.28, h: 0.34, fontFace: HEAD, fontSize: 15, bold: true, color: TW.navy });
    s.addText(c.label.toUpperCase(), { x: x + 0.14, y: y + 0.44, w: w - 0.28, h: 0.24, fontFace: BODY, fontSize: 7.5, color: TW.steel, charSpacing: 1 });
  });
}

// ── grid section (paginated) ──────────────────────────────────────────────────
const M = 0.48; // side margin
function estLines(text: string, wIn: number, fontSize: number): number {
  if (!text) return 1;
  const charsPerLine = Math.max(6, Math.floor(wIn * (110 / fontSize)));
  return Math.max(1, Math.ceil(text.length / charsPerLine));
}
async function addSectionGrid(pptx: PptxGenJS, section: GridSection, spec: TwReportSpec, twLight: string | null, pageRef: { n: number }) {
  const cols = section.columns;
  const totalW = cols.reduce((t, c) => t + c.w, 0);
  const scale = (PAGE_W - M * 2) / totalW;
  const widths = cols.map(c => c.w * scale);
  const chips = computeChips(section);
  const fontSize = 9;
  let rowIdx = 0;
  let pagePart = 0;
  while (rowIdx < section.rows.length || pagePart === 0) {
    const s = pptx.addSlide();
    pagePart++;
    const title = pagePart === 1 ? section.title : `${section.title} (cont.)`;
    const dateStr = new Date().toLocaleDateString('en-US');
    await addBand(s, `${title} (${dateStr})`, twLight, spec.portfolioLogo);
    let y = 1.56;
    if (pagePart === 1 && chips.length) { addChips(s, chips, y); y += 1.0; }
    // header row
    let x = M;
    s.addShape('rect', { x: M, y, w: PAGE_W - M * 2, h: 0.34, fill: { color: TW.sky } });
    cols.forEach((c, i) => {
      s.addText(c.label, { x: x + 0.04, y, w: widths[i] - 0.08, h: 0.34, fontFace: BODY, fontSize: 9, bold: true, color: TW.navy, align: c.align ?? 'left', valign: 'middle' });
      x += widths[i];
    });
    y += 0.34;
    // body rows
    let zebra = 0;
    while (rowIdx < section.rows.length) {
      const r = section.rows[rowIdx];
      const lines = Math.max(...cols.map((c, i) => c.key === 'num' ? 1 : estLines(r.cells[c.key] ?? '', widths[i], fontSize)));
      const rowH = Math.max(0.36, lines * 0.158 + 0.14);
      if (y + rowH > PAGE_H - 0.46) break;
      if (zebra % 2 === 1) s.addShape('rect', { x: M, y, w: PAGE_W - M * 2, h: rowH, fill: { color: TW.ivory } });
      s.addShape('line', { x: M, y: y + rowH, w: PAGE_W - M * 2, h: 0, line: { color: 'E4E0D8', width: 0.5 } });
      let cx = M;
      cols.forEach((c, i) => {
        const raw = r.cells[c.key] ?? '';
        const isNum = c.key === 'num';
        s.addText(raw, {
          x: cx + 0.04, y: y + 0.03, w: widths[i] - 0.08, h: rowH - 0.06,
          fontFace: BODY, fontSize: isNum ? 9.5 : fontSize,
          bold: isNum, color: isNum ? TW.blue : TW.navyDeep,
          align: c.align ?? 'left', valign: 'top',
        });
        cx += widths[i];
      });
      y += rowH; zebra++; rowIdx++;
    }
    if (section.rows.length === 0) {
      s.addText('No records in this section.', { x: M, y: y + 0.2, w: 6, h: 0.3, fontFace: BODY, fontSize: 10, italic: true, color: TW.steel });
    }
    addFooter(s, `${spec.coverTitle} | ${spec.coverSubtitle ?? ''}`, pageRef.n++);
    if (section.rows.length === 0) break;
  }
}

// ── stats + bullets pages ─────────────────────────────────────────────────────
async function addStatsSlide(pptx: PptxGenJS, title: string, stats: StatTile[], spec: TwReportSpec, twLight: string | null, pageRef: { n: number }) {
  const s = pptx.addSlide();
  await addBand(s, title, twLight, spec.portfolioLogo);
  const cols = 4, gap = 0.3;
  const w = (PAGE_W - M * 2 - gap * (cols - 1)) / cols;
  stats.forEach((t, i) => {
    const x = M + (i % cols) * (w + gap);
    const y = 1.75 + Math.floor(i / cols) * 1.85;
    s.addShape('roundRect', { x, y, w, h: 1.55, fill: { color: TW.white }, rectRadius: 0.06, line: { color: TW.mist, width: 1 } });
    s.addShape('rect', { x: x + 0.18, y: y + 0.22, w: 0.42, h: 0.045, fill: { color: TW.blue } });
    s.addText(t.value, { x: x + 0.16, y: y + 0.36, w: w - 0.32, h: 0.6, fontFace: HEAD, fontSize: 24, bold: true, color: TW.navy, fit: 'shrink' });
    s.addText(t.label.toUpperCase(), { x: x + 0.16, y: y + 1.02, w: w - 0.32, h: 0.4, fontFace: BODY, fontSize: 8.5, color: TW.steel, charSpacing: 1 });
  });
  addFooter(s, `${spec.coverTitle} | ${spec.coverSubtitle ?? ''}`, pageRef.n++);
}
async function addBulletsSlide(pptx: PptxGenJS, title: string, items: string[], spec: TwReportSpec, twLight: string | null, pageRef: { n: number }) {
  const s = pptx.addSlide();
  await addBand(s, title, twLight, spec.portfolioLogo);
  items.slice(0, 7).forEach((b, i) => {
    const y = 1.85 + i * 0.72;
    s.addShape('ellipse', { x: M, y: y + 0.1, w: 0.12, h: 0.12, fill: { color: TW.blue } });
    if (b && b.trim()) {
      s.addText(b, { x: M + 0.3, y, w: PAGE_W - M * 2 - 0.3, h: 0.6, fontFace: BODY, fontSize: 12, color: TW.navyDeep, valign: 'top' });
    } else {
      s.addShape('line', { x: M + 0.3, y: y + 0.3, w: PAGE_W - M * 2 - 0.6, h: 0, line: { color: 'C9CFD9', width: 0.75 } });
    }
  });
  addFooter(s, `${spec.coverTitle} | ${spec.coverSubtitle ?? ''}`, pageRef.n++);
}

// ── cover & back ──────────────────────────────────────────────────────────────
async function addCover(pptx: PptxGenJS, spec: TwReportSpec, twLight: string | null, photo: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  if (photo) {
    s.addImage({ data: photo, x: 8.33, y: 0, w: 5.0, h: PAGE_H, sizing: { type: 'cover', w: 5.0, h: PAGE_H } });
    s.addShape('rect', { x: 8.33, y: 0, w: 0.06, h: PAGE_H, fill: { color: TW.blue } });
  }
  if (twLight) await fitImage(s, twLight, { x: 0.6, y: 0.55, w: 2.2, h: 0.32 });
  if (spec.coverSubtitle) {
    s.addText(spec.coverSubtitle.toUpperCase(), { x: 0.58, y: 2.35, w: 7.4, h: 0.34, fontFace: BODY, fontSize: 12, color: TW.blue, charSpacing: 3, bold: true });
  }
  s.addText(spec.coverTitle, { x: 0.55, y: 2.7, w: 7.5, h: 1.9, fontFace: HEAD, fontSize: 42, color: TW.white, valign: 'top', fit: 'shrink' });
  s.addShape('rect', { x: 0.6, y: 4.75, w: 0.85, h: 0.05, fill: { color: TW.blue } });
  s.addText(`Presented ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`, {
    x: 0.58, y: 4.95, w: 6, h: 0.32, fontFace: BODY, fontSize: 12, color: TW.slate,
  });
  if (spec.portfolioLogo) {
    s.addText('PREPARED FOR', { x: 0.58, y: 5.78, w: 3, h: 0.26, fontFace: BODY, fontSize: 9, color: TW.slate, charSpacing: 2.5 });
    s.addShape('roundRect', { x: 0.6, y: 6.08, w: 2.7, h: 0.92, fill: { color: TW.white }, rectRadius: 0.08, line: { color: TW.white } });
    await fitImage(s, spec.portfolioLogo, { x: 0.78, y: 6.2, w: 2.34, h: 0.68 });
  }
  s.addText(`© ${new Date().getFullYear()} Transwestern | Confidential and Proprietary | All Rights Reserved`, {
    x: 0.58, y: PAGE_H - 0.4, w: 7, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel,
  });
}
async function addBackCover(pptx: PptxGenJS, spec: TwReportSpec, twLight: string | null) {
  const s = pptx.addSlide();
  s.background = { color: TW.navy };
  if (twLight) await fitImage(s, twLight, { x: 0.6, y: 0.55, w: 2.2, h: 0.32 });
  s.addText('Thank you.', { x: 0.55, y: 2.5, w: 8, h: 1.4, fontFace: HEAD, fontSize: 48, color: TW.blue });
  s.addShape('rect', { x: 0.62, y: 4.05, w: 0.85, h: 0.05, fill: { color: TW.blue } });
  s.addText([
    { text: 'Jordan Wade\n', options: { fontSize: 15, bold: true, color: TW.white } },
    { text: 'Managing Director\n', options: { fontSize: 11, color: TW.slate } },
    { text: 'Transwestern\n', options: { fontSize: 11, color: TW.slate } },
    { text: 'jordan.wade@transwestern.com', options: { fontSize: 11, color: TW.sky } },
  ], { x: 0.58, y: 4.35, w: 5.5, h: 1.6, fontFace: BODY, valign: 'top', lineSpacingMultiple: 1.25 });
  s.addText('Confidential — prepared by Transwestern', {
    x: 0.58, y: PAGE_H - 0.4, w: 6, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel,
  });
}

// ── main entry ────────────────────────────────────────────────────────────────
export async function generateTwReport(spec: TwReportSpec): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'TW', width: PAGE_W, height: PAGE_H });
  pptx.layout = 'TW';
  const [twLight, photo] = await Promise.all([loadTwLogoLight(), loadCoverPhoto()]);
  await addCover(pptx, spec, twLight, photo);
  const pageRef = { n: 2 };
  if (spec.stats) await addStatsSlide(pptx, spec.stats.title, spec.stats.tiles, spec, twLight, pageRef);
  for (const section of spec.sections) await addSectionGrid(pptx, section, spec, twLight, pageRef);
  if (spec.bullets) await addBulletsSlide(pptx, spec.bullets.title, spec.bullets.items, spec, twLight, pageRef);
  await addBackCover(pptx, spec, twLight);
  await pptx.writeFile({ fileName: spec.fileName });
}
