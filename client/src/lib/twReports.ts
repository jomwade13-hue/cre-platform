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
  /** Bullet pages rendered BEFORE the grid sections (e.g. QBR pages 3–4). */
  bulletPagesPre?: { title: string; items: string[] }[];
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
    await fitImage(s, portfolioLogo, { x: 10.55, y: 0.28, w: 2.3, h: 0.76 });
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
  const filled = items.filter(b => b && b.trim());
  if (filled.length) {
    // Numbered cards, two columns — split 'Title — description' on em-dash or double space
    const perCol = Math.ceil(Math.min(items.length, 8) / 2);
    const cardW = (PAGE_W - M * 2 - 0.3) / 2;
    items.slice(0, 8).forEach((raw, i) => {
      const col = Math.floor(i / perCol), row = i % perCol;
      const x = M + col * (cardW + 0.3);
      const cardH = Math.min(1.62, (PAGE_H - 2.1) / perCol - 0.18);
      const y = 1.7 + row * (cardH + 0.18);
      const sep = raw.includes('—') ? '—' : raw.includes('  ') ? '  ' : null;
      const head = sep ? raw.split(sep)[0].trim() : raw.trim();
      const body = sep ? raw.slice(raw.indexOf(sep) + sep.length).trim() : '';
      s.addShape('roundRect', { x, y, w: cardW, h: cardH, fill: { color: TW.white }, rectRadius: 0.06, line: { color: TW.mist, width: 1 } });
      s.addShape('ellipse', { x: x + 0.18, y: y + 0.18, w: 0.34, h: 0.34, fill: { color: TW.blue } });
      s.addText(String(i + 1), { x: x + 0.18, y: y + 0.18, w: 0.34, h: 0.34, fontFace: BODY, fontSize: 12, bold: true, color: TW.white, align: 'center', valign: 'middle' });
      s.addText(head, { x: x + 0.64, y: y + 0.14, w: cardW - 0.82, h: 0.42, fontFace: BODY, fontSize: 11.5, bold: true, color: TW.navy, valign: 'middle', fit: 'shrink' });
      if (body) s.addText(body, { x: x + 0.64, y: y + 0.54, w: cardW - 0.82, h: cardH - 0.66, fontFace: BODY, fontSize: 9.5, color: TW.basalt, valign: 'top', fit: 'shrink' });
    });
  } else {
    items.slice(0, 7).forEach((_b, i) => {
      const y = 1.95 + i * 0.72;
      s.addShape('ellipse', { x: M, y: y + 0.1, w: 0.12, h: 0.12, fill: { color: TW.blue } });
      s.addShape('line', { x: M + 0.3, y: y + 0.22, w: PAGE_W - M * 2 - 0.6, h: 0, line: { color: 'C9CFD9', width: 0.75 } });
    });
  }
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
  for (const bp of spec.bulletPagesPre ?? []) await addBulletsSlide(pptx, bp.title, bp.items, spec, twLight, pageRef);
  for (const section of spec.sections) await addSectionGrid(pptx, section, spec, twLight, pageRef);
  if (spec.bullets) await addBulletsSlide(pptx, spec.bullets.title, spec.bullets.items, spec, twLight, pageRef);
  await addBackCover(pptx, spec, twLight);
  await pptx.writeFile({ fileName: spec.fileName });
}

// ═════════════════════════════════════════════════════════════════════════════
// YEAR IN REVIEW — elevated, client-facing annual report (Dec 2026 spec).
// White editorial pages, condensed headlines, blue label rows, logo wall,
// tech map, 24-month horizon chart, and per-win location spotlights.
// ═════════════════════════════════════════════════════════════════════════════

export interface YirSpotlight {
  tenant: string;
  logo?: string;
  photo?: string;
  type?: string;
  size?: string;
  strategy?: string;
  submarket?: string;
  summary?: string;
  monetaryValueAdd?: string;
  nonMonetaryValueAdd?: string;
  services?: string;
}
export interface YirData {
  year: number;
  portfolioName: string;
  portfolioLogo?: string;
  thankYouNote?: string;
  mapPoints: { lat: number; lng: number }[];
  overviewStats: StatTile[];
  horizon: { label: string; sf: number; count: number }[]; // 24 monthly buckets
  horizonStats: StatTile[];
  initiatives: GridSection;
  results: { stats: StatTile[]; logos: { name: string; logo?: string }[] };
  spotlights: YirSpotlight[];
}

const TEAM = [
  { img: '/team-jwade.jpg', name: 'Jordan Wade', title: 'Managing Director', email: 'jordan.wade@transwestern.com' },
  { img: '/team-amccracken.jpg', name: 'Allie McCracken', title: 'Senior Vice President', email: 'allie.mccracken@transwestern.com' },
  { img: '/team-cbourdelaise.jpg', name: 'Chase Bourdelaise', title: 'Managing Director', email: 'chase.bourdelaise@transwestern.com' },
  { img: '/team-mallen.jpg', name: 'Marc Allen', title: 'Principal', email: 'marc.allen@transwestern.com' },
];

// Dark-canvas US map with glowing location dots, stitched from Esri tiles.
async function buildTechMap(points: { lat: number; lng: number }[]): Promise<string | null> {
  try {
    const Z = 5, T = 256, WORLD = T * Math.pow(2, Z);
    const lonToPx = (lon: number) => ((lon + 180) / 360) * WORLD;
    const latToPx = (lat: number) => {
      const r = (lat * Math.PI) / 180;
      return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD;
    };
    const x0 = Math.floor(lonToPx(-126) / T), x1 = Math.floor(lonToPx(-66) / T);
    const y0 = Math.floor(latToPx(50.5) / T), y1 = Math.floor(latToPx(23.5) / T);
    const cnv = document.createElement('canvas');
    cnv.width = (x1 - x0 + 1) * T; cnv.height = (y1 - y0 + 1) * T;
    const ctx = cnv.getContext('2d');
    if (!ctx) return null;
    const loads: Promise<void>[] = [];
    for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
      loads.push(new Promise<void>((res, rej) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { ctx.drawImage(img, (tx - x0) * T, (ty - y0) * T); res(); };
        img.onerror = () => rej(new Error('tile'));
        img.src = `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${Z}/${ty}/${tx}`;
      }));
    }
    await Promise.all(loads);
    // dots
    points.forEach(pt => {
      if (!isFinite(pt.lat) || !isFinite(pt.lng)) return;
      const px = lonToPx(pt.lng) - x0 * T, py = latToPx(pt.lat) - y0 * T;
      if (px < 0 || py < 0 || px > cnv.width || py > cnv.height) return;
      ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fillStyle = 'rgba(57,139,228,0.25)'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#86CFE0'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    });
    // crop to the US frame
    const cx = lonToPx(-126) - x0 * T, cy = latToPx(50.5) - y0 * T;
    const cw = lonToPx(-66) - lonToPx(-126), chh = latToPx(23.5) - latToPx(50.5);
    const out = document.createElement('canvas');
    out.width = Math.round(cw); out.height = Math.round(chh);
    out.getContext('2d')!.drawImage(cnv, cx, cy, cw, chh, 0, 0, out.width, out.height);
    return out.toDataURL('image/jpeg', 0.9);
  } catch { return null; }
}

function yirChrome(s: PptxGenJS.Slide, eyebrow: string, title: string, page: number) {
  s.background = { color: TW.white };
  s.addText(eyebrow.toUpperCase(), { x: M, y: 0.34, w: 9, h: 0.26, fontFace: BODY, fontSize: 8.5, color: TW.steel, charSpacing: 2.5 });
  s.addText(title, { x: M - 0.02, y: 0.6, w: 11.5, h: 0.78, fontFace: HEAD, fontSize: 32, bold: true, color: TW.navy });
  s.addShape('rect', { x: M, y: 1.46, w: 0.85, h: 0.05, fill: { color: TW.blue } });
  s.addText(String(page), { x: PAGE_W - 0.95, y: PAGE_H - 0.36, w: 0.5, h: 0.26, fontFace: BODY, fontSize: 8, color: TW.steel, align: 'right' });
  s.addText('TRANSWESTERN', { x: M, y: PAGE_H - 0.36, w: 3, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel, charSpacing: 2 });
}
function labelRow(s: PptxGenJS.Slide, x: number, y: number, w: number, label: string, value: string) {
  s.addText(label, { x, y, w: w * 0.42, h: 0.28, fontFace: BODY, fontSize: 9.5, bold: true, color: TW.blue });
  s.addText(value, { x: x + w * 0.4, y, w: w * 0.6, h: 0.28, fontFace: BODY, fontSize: 9.5, color: TW.navyDeep, align: 'right' });
  s.addShape('line', { x, y: y + 0.28, w, h: 0, line: { color: 'D8DEE6', width: 0.75 } });
}

export async function generateYearInReview(data: YirData): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'TW', width: PAGE_W, height: PAGE_H });
  pptx.layout = 'TW';
  const [twLight, twDark] = await Promise.all([loadTwLogoLight(), loadTwLogo()]);
  const hq = (await fetchDataUrl('/learfield-hq.jpg')) ?? (await fetchDataUrl('/report-cover.jpg'));
  const mapImg = await buildTechMap(data.mapPoints);
  const headshots = await Promise.all(TEAM.map(t => fetchDataUrl(t.img)));
  const eyebrow = `${data.portfolioName} | ${data.year} Year in Review`;

  // ── 1 · Cover ──────────────────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    s.background = { color: TW.navy };
    if (hq) s.addImage({ data: hq, x: 0, y: 0, w: PAGE_W, h: PAGE_H, sizing: { type: 'cover', w: PAGE_W, h: PAGE_H } });
    s.addShape('rect', { x: 0, y: 4.1, w: PAGE_W, h: PAGE_H - 4.1, fill: { color: TW.navy, transparency: 18 } });
    if (twLight) await fitImage(s, twLight, { x: 0.6, y: 0.5, w: 2.4, h: 0.36 });
    s.addText(String(data.year), { x: 0.5, y: 4.3, w: 7.5, h: 1.5, fontFace: HEAD, fontSize: 88, bold: true, color: TW.white, charSpacing: 2 });
    s.addText('YEAR IN REVIEW', { x: 0.58, y: 5.8, w: 7.5, h: 0.5, fontFace: BODY, fontSize: 24, bold: true, color: TW.white, charSpacing: 5 });
    s.addShape('rect', { x: 0.62, y: 6.42, w: 1.1, h: 0.05, fill: { color: TW.blue } });
    if (data.portfolioLogo) await fitImage(s, data.portfolioLogo, { x: 0.62, y: 6.56, w: 2.8, h: 0.62 });
    else s.addText(data.portfolioName.toUpperCase(), { x: 0.58, y: 6.56, w: 7, h: 0.4, fontFace: BODY, fontSize: 14, bold: true, color: TW.sky, charSpacing: 3 });
  }

  // ── 2 · Thank You & Contents ───────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    s.background = { color: TW.white };
    s.addShape('rect', { x: 0, y: 0, w: PAGE_W, h: 0.16, fill: { color: TW.navy } });
    s.addText('THANK YOU!', { x: M, y: 0.5, w: 6.5, h: 0.7, fontFace: HEAD, fontSize: 34, bold: true, color: TW.navy });
    s.addShape('rect', { x: M, y: 1.26, w: 0.85, h: 0.05, fill: { color: TW.blue } });
    const note = data.thankYouNote ?? `As we close out ${data.year}, we want to express our sincere appreciation to the entire ${data.portfolioName.replace(/ Portfolio$/i, '')} team for your trust and partnership. This year we built the systems, visibility, and momentum that turn a national real estate footprint into a strategic advantage — and the results in these pages reflect what our teams accomplished together. We look forward to carrying that momentum into ${data.year + 1}.`;
    s.addText(note, { x: M, y: 1.5, w: 6.7, h: 3.1, fontFace: BODY, fontSize: 11.5, color: TW.basalt, valign: 'top', lineSpacingMultiple: 1.3 });
    // headshots
    const hw = 1.42, gap = 0.22;
    for (let i = 0; i < TEAM.length; i++) {
      const x = M + i * (hw + gap);
      const y = 5.0;
      if (headshots[i]) s.addImage({ data: headshots[i]!, x, y, w: hw, h: hw, sizing: { type: 'cover', w: hw, h: hw } });
      s.addShape('rect', { x, y: y + hw, w: hw, h: 0.045, fill: { color: TW.blue } });
      s.addText(TEAM[i].name.toUpperCase(), { x: x - 0.05, y: y + hw + 0.08, w: hw + 0.1, h: 0.24, fontFace: BODY, fontSize: 8.5, bold: true, color: TW.navy, align: 'center' });
      s.addText(TEAM[i].title, { x: x - 0.1, y: y + hw + 0.3, w: hw + 0.2, h: 0.24, fontFace: BODY, fontSize: 7.5, color: TW.steel, align: 'center' });
    }
    // contents
    s.addText('CONTENTS', { x: 8.1, y: 1.3, w: 4, h: 0.5, fontFace: HEAD, fontSize: 24, bold: true, color: TW.navy });
    const toc: [string, number][] = [
      ['SYSTEMS AND PROCESSES', 3], ['PORTFOLIO OVERVIEW', 4], ['NEXT 24-MONTHS', 5],
      ['ACTIVE INITIATIVES', 6], ['RESULTS AT A GLANCE', 7], ['LOCATION SPOTLIGHTS', 8],
    ];
    toc.forEach(([t, pg], i) => {
      const y = 2.0 + i * 0.62;
      s.addShape('rect', { x: 8.1, y, w: 3.6, h: 0.4, fill: { color: TW.navy } });
      s.addText(t, { x: 8.22, y, w: 3.4, h: 0.4, fontFace: BODY, fontSize: 9.5, bold: true, color: TW.white, valign: 'middle', charSpacing: 1 });
      s.addText(String(pg), { x: 11.85, y, w: 0.6, h: 0.4, fontFace: BODY, fontSize: 11, bold: true, color: TW.blue, valign: 'middle' });
    });
    s.addText('2', { x: PAGE_W - 0.95, y: PAGE_H - 0.36, w: 0.5, h: 0.26, fontFace: BODY, fontSize: 8, color: TW.steel, align: 'right' });
  }

  // ── 3 · Systems & Processes ────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    yirChrome(s, eyebrow, 'Systems & Processes', 3);
    const items: [string, string][] = [
      ['Weekly Portfolio Calls', 'Review of all active real estate and construction projects with the Learfield team.'],
      ['Quarterly Finance Director Reports', 'Review of all active and upcoming projects with Finance Directors.'],
      ['Consistent Financial Modeling', 'A financial analysis for the finance teams on every location, supporting forecasting and reporting.'],
      ['Construction Management Ad-Hoc', 'Transwestern leads construction — master budgets, value engineering, and managing projects start to finish.'],
      ['Decommission & Close-Out Checklist', 'A close-out checklist for local teams to follow for proper close-out of services.'],
      ['Lease Administration System', 'A comprehensive database of all corporate and off-campus leases, tracking critical dates and lease financials.'],
    ];
    const cardW = (PAGE_W - M * 2 - 0.3) / 2, cardH = 1.56;
    items.forEach(([head, body], i) => {
      const x = M + (i % 2) * (cardW + 0.3);
      const y = 1.78 + Math.floor(i / 2) * (cardH + 0.2);
      s.addShape('roundRect', { x, y, w: cardW, h: cardH, fill: { color: TW.ivory }, rectRadius: 0.07, line: { color: TW.mist, width: 1 } });
      s.addShape('ellipse', { x: x + 0.2, y: y + 0.2, w: 0.4, h: 0.4, fill: { color: TW.blue } });
      s.addText(String(i + 1), { x: x + 0.2, y: y + 0.2, w: 0.4, h: 0.4, fontFace: BODY, fontSize: 14, bold: true, color: TW.white, align: 'center', valign: 'middle' });
      s.addText(head, { x: x + 0.74, y: y + 0.16, w: cardW - 0.95, h: 0.44, fontFace: BODY, fontSize: 12.5, bold: true, color: TW.navy, valign: 'middle', fit: 'shrink' });
      s.addText(body, { x: x + 0.74, y: y + 0.6, w: cardW - 0.95, h: cardH - 0.74, fontFace: BODY, fontSize: 10, color: TW.basalt, valign: 'top', fit: 'shrink' });
    });
  }

  // ── 4 · Portfolio Overview ─────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    yirChrome(s, eyebrow, 'Portfolio Overview', 4);
    if (mapImg) {
      s.addImage({ data: mapImg, x: 4.35, y: 1.8, w: 8.5, h: 5.2, sizing: { type: 'contain', w: 8.5, h: 5.2 } });
    } else {
      s.addShape('roundRect', { x: 4.35, y: 1.8, w: 8.5, h: 5.2, fill: { color: TW.navy }, rectRadius: 0.08 });
      s.addText('Location map unavailable offline', { x: 4.35, y: 4.2, w: 8.5, h: 0.4, fontFace: BODY, fontSize: 11, color: TW.slate, align: 'center' });
    }
    data.overviewStats.slice(0, 5).forEach((t, i) => {
      const y = 1.8 + i * 1.04;
      s.addShape('rect', { x: M, y: y + 0.04, w: 0.05, h: 0.88, fill: { color: TW.blue } });
      s.addText(t.value, { x: M + 0.18, y, w: 3.5, h: 0.52, fontFace: HEAD, fontSize: 24, bold: true, color: TW.navy, fit: 'shrink' });
      s.addText(t.label.toUpperCase(), { x: M + 0.18, y: y + 0.54, w: 3.5, h: 0.3, fontFace: BODY, fontSize: 8.5, color: TW.steel, charSpacing: 1.5 });
    });
  }

  // ── 5 · Next 24-Months ─────────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    yirChrome(s, eyebrow, 'Next 24-Months', 5);
    data.horizonStats.slice(0, 3).forEach((t, i) => {
      const w = 3.4, x = M + i * (w + 0.3);
      s.addShape('roundRect', { x, y: 1.72, w, h: 0.8, fill: { color: TW.sandLight }, rectRadius: 0.06, line: { color: TW.sand } });
      s.addText(t.value, { x: x + 0.16, y: 1.8, w: w - 0.3, h: 0.36, fontFace: HEAD, fontSize: 16, bold: true, color: TW.navy, fit: 'shrink' });
      s.addText(t.label.toUpperCase(), { x: x + 0.16, y: 2.18, w: w - 0.3, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel, charSpacing: 1 });
    });
    // bar chart: expiring RSF per month over next 24 months, count on top
    const plotX = M + 0.3, plotY = 2.9, plotW = PAGE_W - M * 2 - 0.5, plotH = 3.5;
    const maxSF = Math.max(1, ...data.horizon.map(h => h.sf));
    s.addShape('line', { x: plotX, y: plotY + plotH, w: plotW, h: 0, line: { color: TW.steel, width: 1 } });
    s.addText('SIZE (RSF)', { x: M - 0.3, y: plotY + plotH / 2 - 0.15, w: 1.2, h: 0.3, fontFace: BODY, fontSize: 7.5, color: TW.steel, rotate: 270, align: 'center' });
    const bw = plotW / 24;
    data.horizon.slice(0, 24).forEach((hb, i) => {
      const x = plotX + i * bw;
      const h = hb.sf > 0 ? Math.max(0.06, (hb.sf / maxSF) * (plotH - 0.5)) : 0;
      if (h > 0) {
        s.addShape('roundRect', { x: x + bw * 0.16, y: plotY + plotH - h, w: bw * 0.68, h, fill: { color: TW.blue }, rectRadius: 0.025 });
        s.addText(String(hb.count), { x: x - 0.1, y: plotY + plotH - h - 0.28, w: bw + 0.2, h: 0.24, fontFace: BODY, fontSize: 8.5, bold: true, color: TW.navy, align: 'center' });
      }
      if (i % 3 === 0) s.addText(hb.label, { x: x - 0.25, y: plotY + plotH + 0.06, w: bw + 0.5, h: 0.24, fontFace: BODY, fontSize: 7.5, color: TW.steel, align: 'center' });
    });
    s.addText('TIME (MONTHS)', { x: plotX, y: plotY + plotH + 0.32, w: plotW, h: 0.24, fontFace: BODY, fontSize: 7.5, color: TW.steel, align: 'center', charSpacing: 1.5 });
  }

  // ── 6 · Active Initiatives (weekly-style grid in YIR chrome) ───────────────
  {
    const spec: TwReportSpec = { fileName: '', coverTitle: `${data.year} Year in Review`, coverSubtitle: data.portfolioName, portfolioLogo: data.portfolioLogo, sections: [] };
    const pageRef = { n: 6 };
    await addSectionGrid(pptx, { ...data.initiatives, title: 'Active Initiatives' }, spec, twLight, pageRef);
  }

  // ── 7 · Results at a Glance ────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    yirChrome(s, eyebrow, 'Results at a Glance', 7);
    data.results.stats.slice(0, 3).forEach((t, i) => {
      const x = 7.0 + i * 2.1;
      s.addText(t.value, { x, y: 0.42, w: 2.0, h: 0.5, fontFace: HEAD, fontSize: 22, bold: true, color: TW.blue, align: 'center', fit: 'shrink' });
      s.addText(t.label.toUpperCase(), { x, y: 0.92, w: 2.0, h: 0.42, fontFace: BODY, fontSize: 7.5, color: TW.navy, align: 'center', charSpacing: 1 });
    });
    const logos = data.results.logos.slice(0, 24);
    const cols = 6, cw = (PAGE_W - M * 2 - 0.25 * (cols - 1)) / cols, ch = 1.14;
    for (let i = 0; i < logos.length; i++) {
      const x = M + (i % cols) * (cw + 0.25);
      const y = 1.86 + Math.floor(i / cols) * (ch + 0.22);
      s.addShape('roundRect', { x, y, w: cw, h: ch, fill: { color: TW.white }, rectRadius: 0.05, line: { color: 'DDE3EA', width: 1 } });
      if (logos[i].logo) await fitImage(s, logos[i].logo!, { x: x + 0.14, y: y + 0.14, w: cw - 0.28, h: ch - 0.28 });
      else s.addText(logos[i].name, { x: x + 0.06, y, w: cw - 0.12, h: ch, fontFace: BODY, fontSize: 9, bold: true, color: TW.navy, align: 'center', valign: 'middle', fit: 'shrink' });
    }
  }

  // ── 8+ · Location Spotlights (two per page) ────────────────────────────────
  for (let p = 0; p < Math.ceil(data.spotlights.length / 2); p++) {
    const s = pptx.addSlide();
    yirChrome(s, eyebrow, p === 0 ? 'Location Spotlights' : 'Location Spotlights (cont.)', 8 + p);
    for (let k = 0; k < 2; k++) {
      const sp = data.spotlights[p * 2 + k];
      if (!sp) break;
      const x = M + k * ((PAGE_W - M * 2) / 2 + 0.05);
      const w = (PAGE_W - M * 2) / 2 - 0.35;
      let y = 1.74;
      if (sp.logo) { await fitImage(s, sp.logo, { x, y, w: 1.9, h: 0.55 }); }
      else s.addText(sp.tenant, { x, y, w, h: 0.4, fontFace: HEAD, fontSize: 16, bold: true, color: TW.navy });
      y += 0.68;
      if (sp.photo) { s.addImage({ data: sp.photo, x, y, w, h: 1.55, sizing: { type: 'cover', w, h: 1.55 } }); y += 1.67; }
      ([['Type', sp.type], ['Size', sp.size], ['Strategy', sp.strategy], ['Submarket', sp.submarket]] as [string, string | undefined][]) 
        .forEach(([lab, val]) => { if (val) { labelRow(s, x, y, w, lab, val); y += 0.34; } });
      y += 0.1;
      s.addShape('rect', { x, y, w: 1.75, h: 0.3, fill: { color: TW.navy } });
      s.addText('TRANSACTION DETAILS', { x: x + 0.08, y, w: 1.68, h: 0.3, fontFace: BODY, fontSize: 7.5, bold: true, color: TW.white, valign: 'middle', charSpacing: 1 });
      y += 0.4;
      if (sp.summary) { s.addText(sp.summary, { x, y, w, h: 1.15, fontFace: BODY, fontSize: 9, color: TW.basalt, valign: 'top', fit: 'shrink' }); y += 1.2; }
      ([['Monetary Value Add', sp.monetaryValueAdd], ['Non-Monetary Value Add', sp.nonMonetaryValueAdd], ['Services', sp.services]] as [string, string | undefined][]) 
        .forEach(([lab, val]) => { if (val) { labelRow(s, x, y, w, lab, val); y += 0.34; } });
    }
  }

  // ── Back cover ─────────────────────────────────────────────────────────────
  {
    const s = pptx.addSlide();
    s.background = { color: TW.navy };
    if (twLight) await fitImage(s, twLight, { x: 0.6, y: 0.55, w: 2.2, h: 0.32 });
    s.addText('Thank you.', { x: 0.55, y: 1.7, w: 8, h: 1.2, fontFace: HEAD, fontSize: 44, color: TW.blue });
    s.addShape('rect', { x: 0.62, y: 3.0, w: 0.85, h: 0.05, fill: { color: TW.blue } });
    for (let i = 0; i < TEAM.length; i++) {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 0.6 + col * 4.6, y = 3.5 + row * 1.6;
      s.addText([
        { text: TEAM[i].name + '\n', options: { fontSize: 14, bold: true, color: TW.white } },
        { text: TEAM[i].title + ' · Transwestern\n', options: { fontSize: 10, color: TW.slate } },
        { text: TEAM[i].email, options: { fontSize: 10, color: TW.sky } },
      ], { x, y, w: 4.3, h: 1.3, fontFace: BODY, valign: 'top', lineSpacingMultiple: 1.25 });
    }
    if (data.portfolioLogo) await fitImage(s, data.portfolioLogo, { x: 10.1, y: 6.3, w: 2.6, h: 0.7 });
    s.addText('Confidential — prepared by Transwestern', { x: 0.58, y: PAGE_H - 0.4, w: 6, h: 0.26, fontFace: BODY, fontSize: 7.5, color: TW.steel });
  }

  await pptx.writeFile({ fileName: `Year_In_Review_${data.year}_${data.portfolioName.replace(/[^A-Za-z0-9]+/g, '_')}.pptx` });
}
