// PDF-Fassung eines Berichts zum Verschicken, mit eingebauten Fotos und Unterschrift.
// jsPDF wird erst beim ersten Bedarf geladen und liegt offline im Cache.

import {
  WETTER, ABRECHNUNG, artLabel, normPosition, positionLeer, positionSumme, zeileMenge, zeileLeer, aufmassSummen, formatMenge, formatMass, einheitLabel, crewOf, sortCrew, kategorieOf, entryHours, hoursByKategorie,
  workedHours, maschinenStunden, formatHours, formatDate, weekday, gewerkeText, rapportPostenOf, rapportStunden, stundenAufteilung, zahl,
} from './report.js';
import { slug } from './media.js';
import { planElemente, gruppeElemente, massstabFuer, grenzen, berechne as raumBerechne, fmt2 as raumZahl } from './raumgeometrie.js';
import { sortStunden, summe, kw, hatZeiten, stundenOf, typLabel, monatLabel, tage } from './stunden.js';
import { zahlText, einheitText, mengeText } from './verbrauch.js';
import { bedenkenBrief } from './bedenken.js';

let loading;
export function loadJsPdf() {
  if (window.jspdf) return Promise.resolve(window.jspdf);
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => resolve(window.jspdf);
    s.onerror = () => { loading = null; reject(new Error('PDF-Modul konnte nicht geladen werden.')); };
    document.head.appendChild(s);
  });
  return loading;
}

// Die eingebaute PDF-Schrift kennt nur westeuropäische Zeichen (Windows-1252). Ein einziges
// anderes Zeichen (z. B. Ū, ł, ș) macht sonst die ganze Zeile zu gesperrtem Zeichensalat.
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const ERSATZ = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', ħ: 'h', Ħ: 'H', ŧ: 't', Ŧ: 'T', '−': '-', '⊕': '+', '≈': '~' };

function zeichenOk(c) {
  const n = c.codePointAt(0);
  return n < 0x80 || (n >= 0xa0 && n <= 0xff) || CP1252_EXTRA.includes(c) || c === '\n';
}

export function pdfText(t) {
  if (typeof t !== 'string') return Array.isArray(t) ? t.map(pdfText) : t;
  if ([...t].every(zeichenOk)) return t;
  return [...t.normalize('NFC')].map((c) => {
    if (zeichenOk(c)) return c;
    if (ERSATZ[c] && zeichenOk(ERSATZ[c])) return ERSATZ[c];
    const ohne = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (ohne && [...ohne].every(zeichenOk)) return ohne;
    return /\p{M}/u.test(c) ? '' : '?';
  }).join('');
}

// jsPDF-Dokument, dessen Text-Funktionen nur noch darstellbare Zeichen bekommen.
export function neuesPdf(jsPDF) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  for (const f of ['text', 'splitTextToSize', 'getTextWidth']) {
    const orig = doc[f].bind(doc);
    doc[f] = (t, ...rest) => orig(pdfText(t), ...rest);
  }
  return doc;
}

export function stundenPdfName(name, ym) {
  return `Stundennachweis_${ym}_${slug(name) || 'mitarbeiter'}.pdf`;
}

export function pdfFileName(r) {
  return `${artLabel(r)}_${r.datum}_${slug(r.baustelle) || 'bericht'}.pdf`;
}

// Bild als JPEG mit Größe; dreht Handyfotos richtig und verkleinert große Bilder.
async function toJpeg(src, maxPx = 1400) {
  const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const ACCENT = [62, 150, 66]; // Grün aus dem Firmenlogo
const FIRMA = 'MT+ Füß & Wesolowski GbR · Steinbeisstr. 8 · 72510 Stetten';
const LOGO = 'icons/logo-mt.jpg'; // Pinselfläche ohne Schrift, MT+ wird scharf darübergesetzt
const LOGO_PX = { w: 364, h: 219 }; // Maße der Vorlage, auf die sich die Positionen beziehen
const FIRMEN_GRUEN = [38, 134, 48];
const INK = [28, 31, 36];
const MUTED = [104, 110, 120];
const LINE = [222, 218, 212];
const SOFT = [246, 243, 238];

// Briefkopf: Schrift als echte Schrift (scharf), nur die Pinselfläche ist ein Bild.
// Gibt die y-Position unter dem Briefkopf zurück.
export async function briefkopf(doc, { W, M, font, color }) {
  const KH = 40; // Höhe des Briefkopfs in mm
  const top = 6;
  const k = KH / LOGO_PX.h; // mm pro Pixel der Vorlage
  const logo = await toJpeg(LOGO, 1600);
  const lx = W - M - LOGO_PX.w * k + 4;
  if (logo) doc.addImage(logo.data, 'JPEG', lx, top, LOGO_PX.w * k, KH);
  const pt = (px) => (px * k) / 0.3528; // Schriftgröße aus Pixelhöhe der Vorlage
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(pt(83.6));
  doc.text('MT', lx + 57 * k, top + 159 * k);
  doc.setFontSize(pt(65.6));
  doc.text('+', lx + 191.8 * k, top + 104 * k);

  font('bold', 15.5); color(FIRMEN_GRUEN);
  doc.text('Stuckateurmeisterbetrieb', M, top + 16);
  doc.text('Füß & Wesolowski GbR', M, top + 22.5);
  const leistungen = [['Sanierung', 'Nassputz'], ['Trockenbau', 'Wärmedämmung']];
  leistungen.forEach((row, i) => {
    row.forEach((t, j) => {
      const x = M + j * 30;
      const yy = top + 28.3 + i * 4.3;
      font('bold', 8.5); color(FIRMEN_GRUEN);
      doc.text('+', x, yy);
      font('normal', 8.5); color(MUTED);
      doc.text(t, x + 3.5, yy);
    });
  });
  font('normal', 7.5); color(INK);
  const adr = 'MT+ Füß & Wesolowski GbR + Steinbeisstr. 8 + 72510 Stetten';
  doc.text(adr, M, top + 38.2);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.15);
  doc.line(M, top + 39, M + doc.getTextWidth(adr), top + 39);
  const y = top + KH + 3;
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.6);
  doc.line(M, y, W - M, y);
  doc.setLineWidth(0.2);
  return y;
}

export async function buildPdf(r, files, author) {
  const { jsPDF } = await loadJsPdf();
  const doc = neuesPdf(jsPDF);
  await drawReport(doc, r, files, author);
  fusszeilen(doc, [{ von: 1, bis: doc.getNumberOfPages(), text: reportLabel(r) }]);
  doc.setProperties({ title: reportLabel(r).replace(' · ', ' '), author: author || '' });
  return doc.output('blob');
}

function reportLabel(r) {
  return `${artLabel(r)} ${formatDate(r.datum)}${r.baustelle ? ` · ${r.baustelle}` : ''}`;
}

// Fußzeile mit Seitenzahl; ranges: [{ von, bis, text }]
export function fusszeilen(doc, ranges) {
  const W = 210;
  const H = 297;
  const M = 16;
  const pages = doc.getNumberOfPages();
  for (const rg of ranges) {
    for (let p = rg.von; p <= rg.bis; p++) {
      doc.setPage(p);
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.2);
      doc.line(M, H - 13, W - M, H - 13);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
      doc.text(rg.text, M, H - 8.5);
      doc.text(`Seite ${p} von ${pages}`, W - M, H - 8.5, { align: 'right' });
      doc.text(FIRMA, W / 2, H - 4, { align: 'center' });
    }
  }
}

// Zeichnet einen Bericht ab einer neuen Seite in ein bestehendes PDF.
async function drawReport(doc, r, files, author, { neueSeite = false } = {}) {
  if (neueSeite) doc.addPage();
  const W = 210;
  const H = 297;
  const M = 16; // Rand
  const CW = W - 2 * M;
  const BOTTOM = H - 18;
  let y = M;

  const color = (c) => doc.setTextColor(...c);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const newPage = () => { doc.addPage(); y = M; };
  const ensure = (h) => { if (y + h > BOTTOM) newPage(); };

  const isRapport = r.art === 'rapport';
  const isBedenken = r.art === 'bedenken';
  const isAufmass = r.art === 'aufmass';
  const title = artLabel(r);

  y = await briefkopf(doc, { W, M, font, color });
  if (isBedenken) {
    y = await bedenkenSeite(doc, r, files, author, { y, W, M, CW, BOTTOM, font, color, newPage: () => { doc.addPage(); return M; } });
    y += 4;
  } else {
  y += 10;
  font('bold', 22); color(INK);
  doc.text(title, M, y);
  font('normal', 11); color(MUTED);
  doc.text(`${weekday(r.datum)}, ${formatDate(r.datum)}`, W - M, y, { align: 'right' });
  y += 9;
  font('bold', 14); color(INK);
  const siteLines = doc.splitTextToSize(r.baustelle || 'Ohne Baustelle', CW);
  doc.text(siteLines, M, y);
  y += siteLines.length * 6;
  if (r.adresse) { font('normal', 10.5); color(MUTED); doc.text(r.adresse, M, y); y += 5.5; }
  y += 3;

  // Eckdaten als Kästchen
  const wetter = (r.wetter || []).map((id) => WETTER.find((w) => w.id === id)?.label).filter(Boolean).join(', ');
  const facts = isAufmass ? [
    ['Auftraggeber', r.auftraggeber],
    ['Art der Arbeit', r.arbeitsart],
    ['Auftragsnummer', r.auftrag],
    ['Aufgestellt von', author],
  ].filter((f) => f[1] && String(f[1]).trim()) : [
    ['Auftragsnummer', r.auftrag],
    ['Stunden gesamt', formatHours(workedHours(r))],
    rapportStunden(r) ? ['Davon Rapport', formatHours(rapportStunden(r))] : null,
    // automatisch geholt: Quelle im Titel, damit der Wert selbst in das Kästchen passt
    [r.wetterAuto ? 'Wetter (Quelle DWD)' : 'Wetter', [wetter, r.temperatur ? `${r.temperatur} °C` : ''].filter(Boolean).join(', ')],
    isRapport ? ['Abrechnung', ABRECHNUNG.find((a) => a.id === (r.abrechnung || 'regie'))?.label] : null,
    ['Erstellt von', author],
  ].filter((f) => f && f[1] && String(f[1]).trim() && f[1] !== '–');
  if (facts.length) {
    const cols = Math.min(facts.length, 3);
    const cellW = CW / cols;
    const rows = Math.ceil(facts.length / cols);
    const cellH = 14;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...LINE);
    doc.roundedRect(M, y, CW, rows * cellH, 2, 2, 'FD');
    facts.forEach(([k, v], i) => {
      const cx = M + (i % cols) * cellW + 4;
      const cy = y + Math.floor(i / cols) * cellH;
      font('normal', 8); color(MUTED);
      doc.text(k.toUpperCase(), cx, cy + 5);
      font('bold', 10.5); color(INK);
      doc.text(doc.splitTextToSize(String(v), cellW - 8)[0], cx, cy + 10.5);
    });
    y += rows * cellH + 8;
  }
  } // Ende Kopf Bericht/Rapport/Aufmaß

  const heading = (text, extra = 0) => {
    ensure(14 + extra);
    font('bold', 12); color(ACCENT);
    doc.text(text, M, y);
    y += 2;
    doc.setDrawColor(...ACCENT);
    doc.setLineWidth(0.4);
    doc.line(M, y, M + CW, y);
    doc.setLineWidth(0.2);
    y += 6;
  };

  // Einfache Tabelle; cols: [{ label, w, align }]
  const table = (cols, rows, { boldLast = false } = {}) => {
    const rowH = 7;
    const head = () => {
      doc.setFillColor(...SOFT);
      doc.rect(M, y - 4.8, CW, rowH, 'F');
      font('bold', 8.5); color(MUTED);
      let x = M;
      for (const c of cols) {
        doc.text(c.label, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += rowH;
    };
    head();
    rows.forEach((row, ri) => {
      if (y + rowH > BOTTOM) { newPage(); head(); }
      const last = boldLast && ri === rows.length - 1;
      font(last ? 'bold' : 'normal', 10); color(INK);
      let x = M;
      row.forEach((cell, ci) => {
        const c = cols[ci];
        const t = doc.splitTextToSize(String(cell ?? ''), c.w - 4)[0] || '';
        doc.text(t, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      });
      doc.setDrawColor(...LINE);
      doc.line(M, y + 2.2, M + CW, y + 2.2);
      y += rowH;
    });
    y += 4;
  };

  // Aufmaß wie auf dem Papierformular
  const positionen = isAufmass ? (r.positionen || []).filter((q) => !positionLeer(q)).map(normPosition) : [];
  if (positionen.length) {
    heading('Aufmaß', 24);
    const cols = [
      { label: 'Lfd. Nr.', w: 14 }, { label: 'Bezeichnung', w: 0 }, { label: 'Stück', w: 13, align: 'right' },
      { label: 'Länge', w: 15, align: 'right' }, { label: 'Breite', w: 15, align: 'right' }, { label: 'Höhe', w: 15, align: 'right' },
      { label: 'Meßgehalt', w: 20, align: 'right' }, { label: 'Abzug', w: 17, align: 'right' }, { label: 'Netto-Meßgehalt', w: 28, align: 'right' },
    ];
    cols[1].w = CW - cols.reduce((a, c) => a + c.w, 0);
    const rowH = 6.4;
    const head = () => {
      doc.setFillColor(...SOFT);
      doc.rect(M, y - 4.5, CW, rowH, 'F');
      font('bold', 7.8); color(MUTED);
      let x = M;
      for (const c of cols) {
        doc.text(c.label, c.align === 'right' ? x + c.w - 1.5 : x + 1.5, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += rowH;
    };
    const zeile = (cells, { bold = [], red = [] } = {}) => {
      if (y + rowH > BOTTOM) { newPage(); head(); }
      let x = M;
      cells.forEach((cell, ci) => {
        const c = cols[ci];
        font(bold.includes(ci) ? 'bold' : 'normal', 9.2); color(red.includes(ci) ? [190, 40, 30] : INK);
        const t = doc.splitTextToSize(String(cell ?? ''), c.w - 3)[0] || '';
        doc.text(t, c.align === 'right' ? x + c.w - 1.5 : x + 1.5, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      });
      y += rowH;
    };
    head();
    for (const q of positionen) {
      const eh = einheitLabel(q.einheit);
      const sum = positionSumme(q);
      const zeilen = q.zeilen.filter((z) => !zeileLeer(z) || z.info);
      const bez = doc.splitTextToSize(q.bezeichnung || '', cols[1].w - 3);
      // Zeilen mit eigenem Text (z. B. „Fenster 1 Laibung“): Bezeichnung als Kopf, Zeilen darunter;
      // lange Texte laufen in die nächste Tabellenzeile weiter
      const mitText = zeilen.some((z) => z.text);
      const reihen = [];
      if (mitText) {
        font('normal', 9.2);
        bez.forEach((b) => reihen.push({ bez: b, z: null }));
        for (const z of zeilen) {
          const ein = z.info ? ' ' : '    ';
          const teile = doc.splitTextToSize(z.text || '', cols[1].w - 3 - doc.getTextWidth(ein));
          (teile.length ? teile : ['']).forEach((t, k) => reihen.push({ bez: ein + t, z: k || z.info ? null : z }));
        }
      } else {
        for (let i = 0; i < Math.max(zeilen.length, bez.length, 1); i++) reihen.push({ bez: bez[i], z: zeilen[i] });
      }
      const n = reihen.length;
      if (y + Math.min(n, 4) * rowH > BOTTOM) { newPage(); head(); }
      for (let i = 0; i < n; i++) {
        if (mitText && i > 0 && y + rowH > BOTTOM) { newPage(); head(); }
        const { bez: bezText, z } = reihen[i];
        const m = z ? zeileMenge(z, q.einheit) : 0;
        const last = i === n - 1;
        zeile([
          i ? '' : q.pos, bezText || '',
          z ? formatMass(z.stueck) : '', z ? formatMass(z.laenge) : '', z ? formatMass(z.breite) : '', z ? formatMass(z.hoehe) : '',
          z && !z.abzug && m ? formatMenge(m) : '', z && z.abzug && m ? formatMenge(m) : '',
          last ? `${formatMenge(sum.netto)} ${eh}` : '',
        ], { bold: last ? [8] : [], red: [7] });
      }
      doc.setDrawColor(...LINE);
      doc.line(M, y - rowH + 2, M + CW, y - rowH + 2);
    }
    y += 3;
    const summen = aufmassSummen(r);
    ensure(10 + summen.length * 7);
    table(
      [{ label: 'Summe', w: CW - 38 }, { label: 'Menge', w: 24, align: 'right' }, { label: '', w: 14 }],
      summen.map((x) => [`Gesamt ${x.label}`, formatMenge(x.menge), x.label]),
      { boldLast: summen.length === 1 },
    );
  }

  // Grundrisse aus dem Raumaufmaß: als Vektorzeichnung im üblichen Maßstab (1:20 … 1:200)
  const raeume = isAufmass ? (r.raeume || []).filter((x) => x.ecken?.length >= 3 && x.massstabGesetzt) : [];
  // Grundriss maßstäblich zeichnen (ein Raum oder mehrere Räume eines Grundrisses)
  const grundrissZeichnen = (was, titel) => {
    const liste = Array.isArray(was) ? was : [was];
    const gr = grenzen(liste);
    const rand = 14; // Platz für Maßketten
    const mst = massstabFuer(liste, CW - 2 * rand, 150);
    const s = 1000 / mst;
    const bw = (gr.x1 - gr.x0) * s;
    const bh = (gr.y1 - gr.y0) * s;
    heading(titel, bh + 2 * rand + 30);
    const x0 = M + (CW - bw) / 2;
    const y0 = y + rand;
    const abb = ([x, yy]) => [x0 + (x - gr.x0) * s, y0 + (yy - gr.y0) * s];
    const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const opt = { wand: 0.6, duenn: 0.2, schrift: 2.6, massAbstand: 7, flaeche: '#f3f5f8', schraege: '#e2e8f0' };
    for (const e of Array.isArray(was) ? gruppeElemente(liste, abb, opt) : planElemente(was, abb, opt)) {
      if (e.art === 'flaeche') {
        doc.setFillColor(...rgb(e.farbe));
        const rel = e.punkte.slice(1).map((q, k) => [q[0] - e.punkte[k][0], q[1] - e.punkte[k][1]]);
        doc.lines(rel, e.punkte[0][0], e.punkte[0][1], [1, 1], 'F', true);
      } else if (e.art === 'linie' || e.art === 'bogen') {
        doc.setDrawColor(...rgb(e.farbe));
        doc.setLineWidth(e.breite);
        doc.setLineDashPattern(e.gestrichelt ? [0.8, 0.6] : [], 0);
        if (e.art === 'linie') doc.line(e.a[0], e.a[1], e.b[0], e.b[1]);
        else {
          let d = e.bis - e.von;
          while (d <= -Math.PI) d += 2 * Math.PI;
          while (d > Math.PI) d -= 2 * Math.PI;
          const n = 24;
          for (let k = 0; k < n; k++) {
            const w1 = e.von + (d * k) / n;
            const w2 = e.von + (d * (k + 1)) / n;
            doc.line(e.m[0] + e.r * Math.cos(w1), e.m[1] + e.r * Math.sin(w1), e.m[0] + e.r * Math.cos(w2), e.m[1] + e.r * Math.sin(w2));
          }
        }
      } else if (e.art === 'text') {
        font(e.fett ? 'bold' : 'normal', e.groesse * 2.835);
        doc.setTextColor(...rgb(e.farbe));
        const w = doc.getTextWidth(e.text);
        const a = ((e.winkel || 0) * Math.PI) / 180;
        // Mitte des Textes auf den Punkt legen (jsPDF dreht gegen den Uhrzeigersinn)
        const hoch = e.groesse * 0.35;
        const sx = e.p[0] - Math.cos(a) * (w / 2) - Math.sin(a) * hoch;
        const sy = e.p[1] - Math.sin(a) * (w / 2) + Math.cos(a) * hoch;
        doc.text(e.text, sx, sy, { angle: -(e.winkel || 0) });
      }
    }
    doc.setLineDashPattern([], 0);
    doc.setLineWidth(0.2);
    y = y0 + bh + rand + 2;
    // Maßstabsleiste 1 m zum Nachprüfen
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.4);
    doc.line(M, y, M + s, y);
    doc.line(M, y - 1.2, M, y + 1.2);
    doc.line(M + s, y - 1.2, M + s, y + 1.2);
    doc.setLineWidth(0.2);
    font('normal', 8.5); color(MUTED);
    doc.text(`1 m · Maßstab 1:${mst} (A4 ohne Anpassen drucken) · Maße in m, blau = gemessen`, M + s + 3, y + 1);
    y += 7;
  };
  // Mehrere Räume in einem Grundriss: zuerst der Gesamtplan
  for (const g of [...new Set(raeume.map((x) => x.gruppe).filter(Boolean))]) {
    const liste = raeume.filter((x) => x.gruppe === g);
    if (liste.length < 2) continue;
    grundrissZeichnen(liste, 'Grundriss gesamt');
    const werte = liste.map((x) => [x, raumBerechne(x)]);
    table(
      [{ label: 'Raum', w: CW - 78 }, { label: 'Boden m²', w: 26, align: 'right' }, { label: 'Wand netto m²', w: 26, align: 'right' }, { label: '', w: 26 }],
      [...werte.map(([x, b]) => [x.name || 'Raum', raumZahl(b.bodenflaeche), raumZahl(b.wandNetto), '']),
        ['Gesamt', raumZahl(werte.reduce((sum, [, b]) => sum + b.bodenflaeche, 0)), raumZahl(werte.reduce((sum, [, b]) => sum + b.wandNetto, 0)), '']],
      { boldLast: true },
    );
  }
  for (const raum of raeume) {
    grundrissZeichnen(raum, `Grundriss ${raum.name || 'Raum'}`);
    const b = raumBerechne(raum);
    table(
      [{ label: 'Wert', w: CW - 40 }, { label: 'Menge', w: 26, align: 'right' }, { label: '', w: 14 }],
      [
        [b.mitSchraege ? 'Raumhöhe (flache Decke)' : 'Raumhöhe', raumZahl(b.hoehe), 'm'],
        ['Bodenfläche', raumZahl(b.bodenflaeche), 'm²'],
        [b.mitSchraege ? 'Deckenfläche waagerecht' : 'Deckenfläche', raumZahl(b.deckenflaeche), 'm²'],
        ...b.schraegen.map((e) => [`Dachschräge an Wand ${e.wandName} (Kniestock ${raumZahl(e.kniestock)} m, ${raumZahl(e.winkel)}°)`, raumZahl(e.flaeche), 'm²']),
        ...b.dachfenster.map((o) => [`${o.name} (${raumZahl(o.breite)} × ${raumZahl(o.laenge)} m), abgezogen`, raumZahl(o.flaeche), 'm²']),
        ...(b.mitSchraege ? [['Dachschrägen netto', raumZahl(b.dachNetto), 'm²']] : []),
        ['Wandumfang', raumZahl(b.umfang), 'lfm'],
        [b.mitSchraege ? 'Wandfläche brutto (Kniestock- und Giebelwände)' : 'Wandfläche brutto (Umfang × Höhe)', raumZahl(b.wandBrutto), 'm²'],
        ['Türflächen', raumZahl(b.tuerFlaeche), 'm²'],
        ['Fensterflächen', raumZahl(b.fensterFlaeche), 'm²'],
        [`Wandfläche netto${raum.einstellungen?.abzug === 'vob' ? ' (Öffnungen bis 2,5 m² übermessen)' : ''}`, raumZahl(b.wandNetto), 'm²'],
      ],
      { boldLast: true },
    );
  }

  // Personal
  const crew = isBedenken ? [] : sortCrew([...crewOf(r)]);
  if (crew.length) {
    heading('Personal und Arbeitszeit', 20);
    table(
      [
        { label: 'Name', w: 58 }, { label: 'Kategorie', w: 34 }, { label: 'Beginn', w: 20 },
        { label: 'Ende', w: 20 }, { label: 'Pause', w: 20 }, { label: 'Stunden', w: CW - 152, align: 'right' },
      ],
      crew.map((e) => [e.name, kategorieOf(e), e.beginn || '–', e.ende || '–', `${e.pause || 0} min`, formatHours(entryHours(e))]),
    );
    const groups = hoursByKategorie(r);
    ensure(10 + groups.length * 7);
    table(
      [{ label: 'Stunden nach Kategorie', w: 92 }, { label: 'Personen', w: 30 }, { label: 'Stunden', w: CW - 122, align: 'right' }],
      [...groups.map((g) => [g.kategorie, g.personen, formatHours(g.stunden)]), ['Gesamt', crew.length, formatHours(workedHours(r))]],
      { boldLast: true },
    );
  }

  // Rapportstunden im Tagesbericht: getrennt von den normalen Stunden
  const rapportPosten = rapportPostenOf(r);
  if (rapportPosten.length) {
    const t = stundenAufteilung(r);
    heading('Rapportstunden (Regie, getrennt abzurechnen)', 20 + rapportPosten.length * 7);
    table(
      [{ label: 'Name', w: 52 }, { label: 'Arbeit als Rapport', w: CW - 52 - 26 }, { label: 'Stunden', w: 26, align: 'right' }],
      [
        ...rapportPosten.map((p) => [p.name || '–', p.arbeit || '–', formatHours(zahl(p.stunden) || null)]),
        ['Summe Rapport', '', formatHours(t.rapport)],
      ],
      { boldLast: true },
    );
    ensure(32);
    table(
      [{ label: 'Aufteilung der Stunden', w: CW - 40 }, { label: 'Stunden', w: 40, align: 'right' }],
      [
        ['Normale Stunden (Vertragsleistung)', formatHours(t.normal)],
        ['Rapportstunden (Regie)', formatHours(t.rapport)],
        ['Gesamt', formatHours(t.gesamt)],
      ],
      { boldLast: true },
    );
  }

  // Maschinen (Rapport)
  const maschinen = isRapport ? (r.maschinen || []).filter((m) => m.bezeichnung || m.stunden) : [];
  if (maschinen.length) {
    heading('Maschinen und Fahrzeuge', 20);
    table(
      [{ label: 'Maschine / Fahrzeug', w: CW - 40 }, { label: 'Stunden', w: 40, align: 'right' }],
      [
        ...maschinen.map((m) => [m.bezeichnung || '–', m.stunden ? formatHours(Number(String(m.stunden).replace(',', '.'))) : '–']),
        ['Gesamt', formatHours(maschinenStunden(r))],
      ],
      { boldLast: true },
    );
  }

  // Freitexte
  const textBlock = (label, text) => {
    if (!text || !text.trim()) return;
    heading(label, 6);
    font('normal', 10.5); color(INK);
    const lines = doc.splitTextToSize(text.trim(), CW);
    for (const line of lines) {
      ensure(5.2);
      doc.text(line, M, y);
      y += 5.2;
    }
    y += 4;
  };
  if (!isBedenken) {
    textBlock('Ausgeführte Arbeiten', [gewerkeText(r) ? `Art der Arbeit: ${gewerkeText(r)}` : '', r.taetigkeiten].filter((x) => x && x.trim()).join('\n'));
    textBlock('Material und Geräte', r.material);
    textBlock('Bemerkungen / Besondere Vorkommnisse', r.bemerkungen);
  }

  // Aufmaß: Aufgestellt / Anerkannt wie auf dem Formular
  if (isAufmass) {
    const img = r.unterschrift?.dataUrl ? await toJpeg(r.unterschrift.dataUrl, 900) : null;
    ensure(46);
    y += 4;
    const bw = (CW - 12) / 2;
    const top = y;
    if (img) {
      const w = 60;
      const h = Math.min(26, (img.h / img.w) * w);
      doc.addImage(img.data, 'JPEG', M + bw + 12, top + 26 - h, w, h);
    }
    font('normal', 10.5); color(INK);
    if (author) doc.text(author, M, top + 24);
    y = top + 28;
    doc.setDrawColor(...INK);
    doc.line(M, y, M + bw, y);
    doc.line(M + bw + 12, y, M + CW, y);
    y += 4.5;
    font('normal', 8.5); color(MUTED);
    doc.text('Aufgestellt, Unterschrift', M, y);
    const when = r.unterschrift?.dataUrl ? ` · ${r.unterschrift.name || ''} · ${new Date(r.unterschrift.zeit).toLocaleDateString('de-DE')}` : '';
    doc.text(`Anerkannt, Unterschrift${when}`, M + bw + 12, y);
    y += 10;
  }

  // Unterschrift (Rapport)
  if (isRapport && r.unterschrift?.dataUrl) {
    const img = await toJpeg(r.unterschrift.dataUrl, 900);
    heading('Unterschrift Bauherr', 40);
    if (img) {
      const w = 70;
      const h = Math.min(30, (img.h / img.w) * w);
      doc.addImage(img.data, 'JPEG', M, y, w, h);
      y += h + 1;
    }
    doc.setDrawColor(...INK);
    doc.line(M, y, M + 80, y);
    y += 4.5;
    font('normal', 9); color(MUTED);
    const when = new Date(r.unterschrift.zeit).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    doc.text(`${r.unterschrift.name || 'Ohne Namen'} · ${when}`, M, y);
    y += 8;
  }

  // Pläne mit Markierungen und Foto-Pins: jeweils über die ganze Breite
  const plaene = files.filter((f) => f.planMarkierung);
  for (const [i, f] of plaene.entries()) {
    const img = await toJpeg(f.blob, 3200);
    if (!img) continue;
    const m = f.planMarkierung;
    const maxH = BOTTOM - M - 30;
    const s = Math.min(CW / img.w, maxH / img.h);
    const w = img.w * s;
    const h = img.h * s;
    if (i === 0) heading(`${isBedenken ? 'Anlage: ' : ''}${plaene.length > 1 ? `Pläne (${plaene.length})` : 'Plan'}`, h + 12);
    else ensure(h + 12);
    doc.addImage(img.data, 'JPEG', M + (CW - w) / 2, y, w, h);
    doc.setDrawColor(...LINE);
    doc.rect(M + (CW - w) / 2, y, w, h);
    y += h + 4.5;
    const nr = [...new Set((m.formen || []).filter((x) => x.typ === 'pin').map((x) => x.nr))].sort((a, b) => a - b);
    font('bold', 9.5); color(INK);
    doc.text(`${m.planName}${m.seite > 1 ? `, Seite ${m.seite}` : ''}`, M, y);
    if (nr.length) {
      font('normal', 9); color(MUTED);
      doc.text(`Fotos auf dem Plan: ${nr.join(', ')}`, M + CW, y, { align: 'right' });
    }
    y += 8;
  }

  // Fotos: zwei pro Zeile
  const images = files.filter((f) => f.type?.startsWith('image/') && f.fotoAufmass?.rolle !== 'original' && !f.planMarkierung && !f.raumAufmass);
  const others = files.filter((f) => !f.type?.startsWith('image/'));
  if (images.length) {
    const gap = 6;
    const cellW = (CW - gap) / 2;
    const maxH = 75;
    heading(`${isBedenken ? 'Anlage: ' : ''}Fotos (${images.length})`, maxH);
    for (let i = 0; i < images.length; i += 2) {
      const pair = (await Promise.all(images.slice(i, i + 2).map((f) => toJpeg(f.blob)))).map((img, k) => ({ img, f: images[i + k] }));
      const sizes = pair.map(({ img }) => {
        if (!img) return { w: cellW, h: 20 };
        const s = Math.min(cellW / img.w, maxH / img.h);
        return { w: img.w * s, h: img.h * s };
      });
      // Bildtexte unter dem Foto (höchstens 4 Zeilen)
      font('normal', 8.5);
      const texte = pair.map(({ f }) => {
        const t = [f.fotoNr ? `Foto ${f.fotoNr}` : '', f.text || ''].filter(Boolean).join(': ');
        return t ? doc.splitTextToSize(t, cellW - 2).slice(0, 4) : [];
      });
      const textH = Math.max(0, ...texte.map((t) => t.length)) * 3.6;
      const rowH = Math.max(...sizes.map((s) => s.h)) + 7 + textH;
      ensure(rowH);
      pair.forEach(({ img, f }, k) => {
        const x = M + k * (cellW + gap);
        const s = sizes[k];
        if (img) {
          doc.addImage(img.data, 'JPEG', x + (cellW - s.w) / 2, y, s.w, s.h);
        } else {
          doc.setDrawColor(...LINE);
          doc.rect(x, y, cellW, s.h);
        }
        if (texte[k].length) {
          font('normal', 8.5); color(INK);
          doc.text(texte[k], x + cellW / 2, y + s.h + 4, { align: 'center', lineHeightFactor: 1.2 });
        } else {
          font('normal', 8); color(MUTED);
          doc.text(doc.splitTextToSize(f.name, cellW)[0], x + cellW / 2, y + s.h + 4, { align: 'center' });
        }
      });
      y += rowH + 3;
    }
  }
  if (others.length) {
    heading('Weitere Anhänge', 8);
    font('normal', 10); color(INK);
    for (const f of others) {
      ensure(5.5);
      doc.text(`• ${f.name}`, M, y);
      y += 5.5;
    }
    y += 2;
  }

}

// Bedenkenanmeldung als Brief nach DIN 5008 (vereinfacht): Empfänger, Betreff, Text nach § 4 Abs. 3 VOB/B,
// Gruß mit Unterschrift und ein Feld für die Empfangsbestätigung. Gibt die y-Position danach zurück.
async function bedenkenSeite(doc, r, files, author, { y, W, M, CW, BOTTOM, font, color, newPage }) {
  const fotos = files.filter((f) => f.type?.startsWith('image/') && f.fotoAufmass?.rolle !== 'original' && !f.planMarkierung && !f.raumAufmass).length;
  const b = bedenkenBrief(r, { fotos });
  const ensure = (h) => { if (y + h > BOTTOM) y = newPage(); };
  const absatz = (text, { size = 10.5, style = 'normal', einzug = 0, abstand = 3 } = {}) => {
    font(style, size); color(INK);
    for (const line of doc.splitTextToSize(text, CW - einzug)) {
      ensure(5);
      doc.text(line, M + einzug, y);
      y += 5;
    }
    y += abstand;
  };

  // Empfänger links, Ort und Datum rechts
  y += 9;
  const top = y;
  font('bold', 10.5); color(INK);
  const empf = doc.splitTextToSize(r.auftraggeber || '', 95);
  doc.text(empf, M, y);
  y += empf.length * 5;
  font('normal', 10.5);
  const anschrift = (r.bdAnschrift || '').split('\n').map((z) => z.trim()).filter(Boolean);
  for (const z of anschrift) { doc.text(doc.splitTextToSize(z, 95)[0], M, y); y += 5; }
  font('normal', 10.5); color(INK);
  doc.text(`Stetten, ${formatDate(r.datum)}`, W - M, top, { align: 'right' });
  y = Math.max(y, top + 22) + 6;

  // Betreff und Bauvorhaben
  font('bold', 12); color(INK);
  doc.text(b.betreff, M, y);
  y += 6;
  const bv = [
    ['Bauvorhaben', [r.baustelle, r.adresse].filter((x) => (x || '').trim()).join(', ')],
    ['Auftrags-Nr.', r.auftrag],
    ['Unsere Leistung', r.bdLeistung],
  ].filter(([, v]) => v && String(v).trim());
  for (const [k, v] of bv) {
    font('bold', 10); color(MUTED);
    doc.text(`${k}:`, M, y);
    font('normal', 10); color(INK);
    const lines = doc.splitTextToSize(String(v), CW - 32);
    doc.text(lines, M + 32, y);
    y += lines.length * 4.8;
  }
  y += 6;

  absatz(b.anrede, { abstand: 2 });
  for (const a of b.absaetze) {
    if (a.titel) {
      ensure(12);
      font('bold', 10.5); color(ACCENT);
      doc.text(`${a.titel}:`, M, y);
      y += 5.5;
    }
    if (a.liste) {
      for (const punkt of a.liste) {
        font('normal', 10.5); color(INK);
        const lines = doc.splitTextToSize(punkt, CW - 6);
        ensure(lines.length * 5);
        doc.text('•', M + 1, y);
        doc.text(lines, M + 6, y);
        y += lines.length * 5;
      }
      y += 3;
    }
    if (a.text) for (const teil of a.text.split('\n')) absatz(teil, { abstand: a.titel ? 1.5 : 3 });
    if (a.titel && a.text) y += 1.5;
  }

  // Gruß, Unterschrift, Name
  ensure(38);
  y += 2;
  font('normal', 10.5); color(INK);
  doc.text(b.gruss, M, y);
  y += 5;
  doc.text('MT+ Füß & Wesolowski GbR', M, y);
  y += 2;
  const sig = r.bdSignatur?.dataUrl ? await toJpeg(r.bdSignatur.dataUrl, 900) : null;
  if (sig) {
    const w = 55;
    const h = Math.min(22, (sig.h / sig.w) * w);
    doc.addImage(sig.data, 'JPEG', M, y, w, h);
    y += h + 1;
  } else {
    y += 14;
  }
  doc.setDrawColor(...INK);
  doc.line(M, y, M + 70, y);
  y += 4.5;
  font('normal', 9.5); color(MUTED);
  doc.text(r.bdUnterzeichner || author || '', M, y);
  y += 7;
  if (b.anlagen) {
    font('normal', 9.5); color(INK);
    doc.text(b.anlagen, M, y);
    y += 7;
  }

  // Empfangsbestätigung des Auftraggebers (vor Ort unterschrieben oder zum Ausfüllen von Hand)
  ensure(36);
  y += 2;
  doc.setDrawColor(...LINE);
  doc.setFillColor(...SOFT);
  doc.roundedRect(M, y, CW, 32, 2, 2, 'FD');
  font('bold', 9.5); color(INK);
  doc.text('Empfang bestätigt (Auftraggeber / Bauleitung)', M + 4, y + 6);
  const u = r.unterschrift?.dataUrl ? r.unterschrift : null;
  const img = u ? await toJpeg(u.dataUrl, 900) : null;
  if (img) {
    const w = 50;
    const h = Math.min(16, (img.h / img.w) * w);
    doc.addImage(img.data, 'JPEG', M + CW - 4 - w, y + 24 - h, w, h);
  }
  font('normal', 10); color(INK);
  if (u) doc.text(`${u.name || ''}, ${new Date(u.zeit).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`, M + 4, y + 23);
  doc.setDrawColor(...INK);
  doc.line(M + 4, y + 25, M + CW / 2 - 4, y + 25);
  doc.line(M + CW / 2 + 4, y + 25, M + CW - 4, y + 25);
  font('normal', 8); color(MUTED);
  doc.text('Name, Datum', M + 4, y + 29);
  doc.text('Unterschrift', M + CW / 2 + 4, y + 29);
  y += 38;
  return y;
}

// Monatlicher Stundennachweis eines Mitarbeiters, immer auf genau einer Seite
// (Zeilenhöhe und Schrift werden an die Anzahl der Zeilen angepasst).
export async function buildStundenPdf(name, ym, entries, opts = {}) {
  const { jsPDF } = await loadJsPdf();
  const doc = neuesPdf(jsPDF);
  await stundenSeite(doc, name, ym, entries, opts);
  doc.setProperties({ title: `Stundennachweis ${monatLabel(ym)} ${name}` });
  return doc.output('blob');
}

// Eine Seite Stundennachweis (auch für das Monats-PDF aller Mitarbeiter)
async function stundenSeite(doc, name, ym, entries, { proTag = true } = {}) {
  const W = 210;
  const H = 297;
  const M = 16;
  const CW = W - 2 * M;
  const BOTTOM = H - 10;
  const color = (c) => doc.setTextColor(...c);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };

  let y = await briefkopf(doc, { W, M, font, color });
  y += 9;
  font('bold', 18); color(INK);
  doc.text('Stundennachweis', M, y);
  font('normal', 11); color(MUTED);
  doc.text(monatLabel(ym), W - M, y, { align: 'right' });
  y += 7;
  font('bold', 12); color(INK);
  doc.text(name || 'Mitarbeiter', M, y);
  y += 7;

  // Zeilen vorbereiten: Einträge und Wochensummen
  const list = sortStunden(entries);
  const zeilen = [];
  let woche = null;
  let wocheH = 0;
  const wocheZeile = () => {
    if (woche != null) zeilen.push({ cells: proTag ? ['', '', `Summe KW ${woche}`, formatHours(wocheH)] : ['', '', `Summe KW ${woche}`, '', '', '', formatHours(wocheH)], bold: true, fill: [237, 245, 237] });
  };
  if (!list.length) zeilen.push({ cells: ['', 'Keine Einträge'] });
  // Pro Tag nur eine Zeile mit den Gesamtstunden (Baustellen des Tages zusammengefasst)
  if (proTag) {
    const tage = new Map();
    for (const e of list) {
      const t = tage.get(e.datum) || { datum: e.datum, typ: e.typ, baustellen: [], h: 0, mitZeit: false };
      if (hatZeiten(e.typ)) { t.typ = e.typ; t.mitZeit = true; t.h += stundenOf(e) || 0; }
      const b = hatZeiten(e.typ) ? e.baustelle : e.notiz;
      if (b && !t.baustellen.includes(b)) t.baustellen.push(b);
      tage.set(e.datum, t);
    }
    for (const t of tage.values()) {
      const w = kw(t.datum);
      if (woche != null && w !== woche) { wocheZeile(); wocheH = 0; }
      woche = w;
      wocheH += t.h;
      zeilen.push({ cells: [`${weekday(t.datum).slice(0, 2)} ${formatDate(t.datum).slice(0, 6)}`, typLabel(t.typ), t.baustellen.join(' + '), t.mitZeit ? formatHours(t.h) : ''] });
    }
  }
  for (const e of proTag ? [] : list) {
    const w = kw(e.datum);
    if (woche != null && w !== woche) { wocheZeile(); wocheH = 0; }
    woche = w;
    const z = hatZeiten(e.typ);
    const h = stundenOf(e);
    wocheH += h || 0;
    zeilen.push({ cells: [
      `${weekday(e.datum).slice(0, 2)} ${formatDate(e.datum).slice(0, 6)}`,
      typLabel(e.typ),
      [e.baustelle, gewerkeText(e), e.notiz].filter(Boolean).join(' · '),
      z ? e.beginn || '–' : '',
      z ? e.ende || '–' : '',
      z ? `${e.pause || 0} min` : '',
      z ? formatHours(h) : '',
    ] });
  }
  wocheZeile();

  // Summen-Kästchen
  const s = summe(list);
  const facts = [
    ['Arbeitsstunden', formatHours(s.stunden)],
    ['Arbeitstage', String(s.arbeitstage)],
    s.urlaub ? ['Urlaub', tage(s.urlaub)] : null,
    s.krank ? ['Krank', tage(s.krank)] : null,
    s.feiertag ? ['Feiertage', String(s.feiertag)] : null,
    s.schule ? ['Berufsschule', tage(s.schule)] : null,
  ].filter(Boolean);
  const perRow = Math.max(facts.length, 3) > 5 ? 3 : Math.max(facts.length, 3);
  const cellW = CW / perRow;
  const factRows = Math.ceil(facts.length / perRow);
  const factH = factRows * 12;

  // Zeilenhöhe so wählen, dass Kopfzeile, alle Zeilen und Summen auf die Seite passen
  const platz = BOTTOM - y - 4 - factH - 4;
  const rowH = Math.max(2.6, Math.min(6.6, platz / (zeilen.length + 1)));
  const fs = Math.min(9.5, rowH * 1.45);
  const base = rowH * 0.7; // Abstand Zeilenoberkante → Schriftlinie

  const cols = proTag ? [
    { label: 'Datum', w: 26 }, { label: 'Art', w: 24 }, { label: 'Baustellen', w: CW - 26 - 24 - 30 }, { label: 'Stunden', w: 30, align: 'right' },
  ] : [
    { label: 'Datum', w: 26 }, { label: 'Art', w: 24 }, { label: 'Baustelle / Notiz', w: 60 },
    { label: 'Beginn', w: 16 }, { label: 'Ende', w: 16 }, { label: 'Pause', w: 16 }, { label: 'Stunden', w: 20, align: 'right' },
  ];
  const cellText = (t, x, c) => doc.text(t, c.align === 'right' ? x + c.w - 2 : x + 2, y + base, { align: c.align === 'right' ? 'right' : 'left' });
  doc.setFillColor(...SOFT);
  doc.rect(M, y, CW, rowH, 'F');
  font('bold', Math.min(8.5, fs)); color(MUTED);
  let x = M;
  for (const c of cols) { cellText(c.label, x, c); x += c.w; }
  y += rowH;
  doc.setDrawColor(...LINE);
  for (const zl of zeilen) {
    if (zl.fill) { doc.setFillColor(...zl.fill); doc.rect(M, y, CW, rowH, 'F'); }
    font(zl.bold ? 'bold' : 'normal', fs); color(INK);
    x = M;
    zl.cells.forEach((cell, i) => {
      const c = cols[i];
      const t = doc.splitTextToSize(String(cell ?? ''), c.w - 3)[0] || '';
      cellText(t, x, c);
      x += c.w;
    });
    doc.line(M, y + rowH, M + CW, y + rowH);
    y += rowH;
  }

  y += 4;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...LINE);
  doc.roundedRect(M, y, CW, factH, 2, 2, 'FD');
  facts.forEach(([k, v], i) => {
    const cx = M + (i % perRow) * cellW + 4;
    const cy = y + Math.floor(i / perRow) * 12;
    font('normal', 7.5); color(MUTED);
    doc.text(k.toUpperCase(), cx, cy + 4.5);
    font('bold', 11); color(i === 0 ? FIRMEN_GRUEN : INK);
    doc.text(v, cx, cy + 9.5);
  });
}

export function stundenAllePdfName(ym) {
  return `Stundennachweise_alle_${ym}.pdf`;
}

// Stunden aller Mitarbeiter eines Monats: Seite 1 Übersicht, danach je Mitarbeiter eine Seite.
// personen: [{ name, kategorie, eintraege }]
export async function buildStundenAllePdf(ym, personen) {
  const { jsPDF } = await loadJsPdf();
  const doc = neuesPdf(jsPDF);
  const W = 210;
  const M = 16;
  const CW = W - 2 * M;
  const color = (c) => doc.setTextColor(...c);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };

  let y = await briefkopf(doc, { W, M, font, color });
  y += 9;
  font('bold', 18); color(INK);
  doc.text('Stunden aller Mitarbeiter', M, y);
  font('normal', 11); color(MUTED);
  doc.text(monatLabel(ym), W - M, y, { align: 'right' });
  y += 9;

  const cols = [
    { label: 'Mitarbeiter', w: 56 }, { label: 'Kategorie', w: 28 }, { label: 'Arbeitstage', w: 22, align: 'right' },
    { label: 'Urlaub', w: 18, align: 'right' }, { label: 'Krank', w: 18, align: 'right' }, { label: 'Stunden', w: CW - 142, align: 'right' },
  ];
  const rowH = 7;
  const zeile = (cells, { kopf = false, fett = false, fill = null } = {}) => {
    if (fill) { doc.setFillColor(...fill); doc.rect(M, y, CW, rowH, 'F'); }
    font(kopf || fett ? 'bold' : 'normal', kopf ? 8.5 : 9.5); color(kopf ? MUTED : INK);
    let x = M;
    cells.forEach((t, i) => {
      const c = cols[i];
      const text = doc.splitTextToSize(String(t ?? ''), c.w - 3)[0] || '';
      doc.text(text, c.align === 'right' ? x + c.w - 2 : x + 2, y + 4.8, { align: c.align === 'right' ? 'right' : 'left' });
      x += c.w;
    });
    doc.setDrawColor(...LINE);
    doc.line(M, y + rowH, M + CW, y + rowH);
    y += rowH;
  };
  zeile(cols.map((c) => c.label), { kopf: true, fill: SOFT });
  const gesamt = { tage: 0, urlaub: 0, krank: 0, stunden: 0 };
  for (const p of personen) {
    const s = summe(p.eintraege);
    gesamt.tage += s.arbeitstage; gesamt.urlaub += s.urlaub; gesamt.krank += s.krank; gesamt.stunden += s.stunden;
    zeile([p.name, p.kategorie || '', s.arbeitstage, s.urlaub || '', s.krank || '', formatHours(s.stunden)]);
  }
  zeile(['Gesamt', '', gesamt.tage, gesamt.urlaub || '', gesamt.krank || '', formatHours(gesamt.stunden)], { fett: true, fill: [237, 245, 237] });
  y += 5;
  font('normal', 9); color(MUTED);
  doc.text(`${personen.length} ${personen.length === 1 ? 'Mitarbeiter' : 'Mitarbeiter'} · je Mitarbeiter folgt eine Seite mit allen Einträgen`, M, y);

  for (const p of personen) {
    doc.addPage();
    await stundenSeite(doc, p.name, ym, p.eintraege);
  }
  doc.setProperties({ title: `Stunden aller Mitarbeiter ${monatLabel(ym)}` });
  return doc.output('blob');
}

export function sammelPdfName(titel, von, bis) {
  return `Zusammenfassung_${slug(titel) || 'berichte'}_${von}_bis_${bis}.pdf`;
}

// Mehrere Berichte in einem PDF: Übersicht, Stunden nach Kategorie, Maschinen,
// Materialliste und danach alle Einzelberichte. items: [{ r, files }]
export async function buildSammelPdf({ titel, von, bis, items, author, tagesbericht = false }) {
  const { jsPDF } = await loadJsPdf();
  const doc = neuesPdf(jsPDF);
  const W = 210;
  const H = 297;
  const M = 16;
  const CW = W - 2 * M;
  const BOTTOM = H - 18;
  const color = (c) => doc.setTextColor(...c);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  let y = await briefkopf(doc, { W, M, font, color });
  const newPage = () => { doc.addPage(); y = M + 4; };

  const list = [...items].sort((a, b) => a.r.datum.localeCompare(b.r.datum));
  const mehrereBaustellen = new Set(list.map((x) => x.r.baustelle)).size > 1;
  const nT = list.filter((x) => x.r.art !== 'rapport').length;
  const nR = list.length - nT;

  y += 10;
  font('bold', 20); color(INK);
  const kopf = tagesbericht ? `Tagesbericht – ${titel}` : `Zusammenfassung – ${titel}`;
  doc.text(doc.splitTextToSize(kopf, CW), M, y);
  y += 7 * doc.splitTextToSize(kopf, CW).length;
  font('normal', 10.5); color(MUTED);
  const arten = [nT ? `${nT} ${nT === 1 ? 'Tagesbericht' : 'Tagesberichte'}` : '', nR ? `${nR} ${nR === 1 ? 'Rapport' : 'Rapporte'}` : ''].filter(Boolean).join(', ');
  const seiteHinweis = { page: doc.getNumberOfPages(), y };
  y += 8;

  const heading = (text, need = 20) => {
    if (y + need > BOTTOM) newPage();
    y += 4;
    font('bold', 12); color(ACCENT);
    doc.text(text, M, y);
    y += 2;
    doc.setDrawColor(...ACCENT);
    doc.setLineWidth(0.4);
    doc.line(M, y, M + CW, y);
    doc.setLineWidth(0.2);
    y += 6;
  };

  // Tabelle mit umbrechenden Zellen; cols: [{ label, w, align }]
  const table = (cols, rows, { boldLast = false } = {}) => {
    const head = () => {
      doc.setFillColor(...SOFT);
      doc.rect(M, y - 4.6, CW, 6.6, 'F');
      font('bold', 8); color(MUTED);
      let x = M;
      for (const c of cols) {
        doc.text(c.label, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += 6.6;
    };
    head();
    rows.forEach((row, ri) => {
      const last = boldLast && ri === rows.length - 1;
      font(last ? 'bold' : 'normal', 9);
      const cells = row.map((cell, ci) => doc.splitTextToSize(String(cell ?? ''), cols[ci].w - 4).slice(0, 4));
      const h = Math.max(1, ...cells.map((c) => c.length)) * 4.2 + 2.4;
      // Summenzeile nicht allein auf eine neue Seite stellen
      const extra = boldLast && ri === rows.length - 2 ? 7 : 0;
      if (y + h + extra > BOTTOM) { newPage(); head(); font(last ? 'bold' : 'normal', 9); }
      color(INK);
      let x = M;
      cells.forEach((lines, ci) => {
        const c = cols[ci];
        doc.text(lines, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      });
      doc.setDrawColor(...LINE);
      doc.line(M, y + h - 4.2, M + CW, y + h - 4.2);
      y += h;
    });
    y += 2;
  };

  // Übersicht
  const cols = mehrereBaustellen
    ? [{ label: 'Datum', w: 18 }, { label: 'Art', w: 24 }, { label: 'Baustelle', w: 32 }, { label: 'Personal', w: 30 }, { label: 'Ausgeführte Arbeiten', w: CW - 122 }, { label: 'Stunden', w: 18, align: 'right' }]
    : [{ label: 'Datum', w: 18 }, { label: 'Art', w: 24 }, { label: 'Personal', w: 40 }, { label: 'Ausgeführte Arbeiten', w: CW - 100 }, { label: 'Stunden', w: 18, align: 'right' }];
  let gesamt = 0;
  const rows = list.map(({ r }) => {
    const h = workedHours(r) || 0;
    gesamt += h;
    const crew = crewOf(r).map((e) => e.name).join(', ');
    const t = [gewerkeText(r), (r.taetigkeiten || '').trim()].filter(Boolean).join(' – ').replace(/\s+/g, ' ');
    const kurz = t.length > 140 ? `${t.slice(0, 140)} …` : t;
    const base = [formatDate(r.datum).slice(0, 6) + formatDate(r.datum).slice(8), artLabel(r)];
    return mehrereBaustellen ? [...base, r.baustelle, crew, kurz, formatHours(h || null)] : [...base, crew, kurz, formatHours(h || null)];
  });
  rows.push(mehrereBaustellen ? ['Gesamt', '', '', '', '', formatHours(gesamt)] : ['Gesamt', '', '', '', formatHours(gesamt)]);
  heading(tagesbericht ? 'Baustellen an diesem Tag' : 'Übersicht', 30);
  table(cols, rows, { boldLast: true });

  // Rapportstunden aus Tagesberichten getrennt: je Baustelle normale Stunden / Rapport, dann jede Rapport-Arbeit
  const mitRapport = list.filter(({ r }) => r.art !== 'rapport' && rapportPostenOf(r).length);
  if (mitRapport.length) {
    const jeBaustelle = new Map();
    for (const { r } of list) {
      if (r.art === 'rapport') continue;
      const k = r.baustelle || 'Ohne Baustelle';
      const x = jeBaustelle.get(k) || { gesamt: 0, rapport: 0 };
      x.gesamt += workedHours(r) || 0;
      x.rapport += rapportStunden(r) || 0;
      jeBaustelle.set(k, x);
    }
    const bRows = [...jeBaustelle].map(([k, x]) => [k, formatHours(Math.max(0, x.gesamt - x.rapport)), formatHours(x.rapport || null), formatHours(x.gesamt)]);
    const sum = [...jeBaustelle.values()].reduce((a, x) => ({ gesamt: a.gesamt + x.gesamt, rapport: a.rapport + x.rapport }), { gesamt: 0, rapport: 0 });
    bRows.push(['Gesamt', formatHours(Math.max(0, sum.gesamt - sum.rapport)), formatHours(sum.rapport), formatHours(sum.gesamt)]);
    heading('Rapportstunden (Regie, getrennt abzurechnen)', 30);
    table([{ label: 'Baustelle', w: CW - 84 }, { label: 'Normal (Auftrag)', w: 30, align: 'right' }, { label: 'Rapport', w: 26, align: 'right' }, { label: 'Gesamt', w: 28, align: 'right' }], bRows, { boldLast: true });
    const pRows = [];
    for (const { r } of mitRapport) {
      for (const p of rapportPostenOf(r)) {
        pRows.push([formatDate(r.datum).slice(0, 6) + formatDate(r.datum).slice(8), ...(mehrereBaustellen ? [r.baustelle] : []), p.name || '', p.arbeit || '', formatHours(zahl(p.stunden) || null)]);
      }
    }
    if (pRows.length) {
      table(mehrereBaustellen
        ? [{ label: 'Datum', w: 18 }, { label: 'Baustelle', w: 36 }, { label: 'Person', w: 34 }, { label: 'Arbeit als Rapport', w: CW - 108 }, { label: 'Stunden', w: 20, align: 'right' }]
        : [{ label: 'Datum', w: 18 }, { label: 'Person', w: 40 }, { label: 'Arbeit als Rapport', w: CW - 78 }, { label: 'Stunden', w: 20, align: 'right' }], pRows);
    }
  }

  // Stunden nach Kategorie und Person
  const kat = new Map();
  for (const { r } of list) {
    for (const e of crewOf(r)) {
      const k = kategorieOf(e);
      if (!kat.has(k)) kat.set(k, { personen: new Map(), stunden: 0 });
      const g = kat.get(k);
      const h = entryHours(e) || 0;
      g.stunden += h;
      g.personen.set(e.name, (g.personen.get(e.name) || 0) + h);
    }
  }
  const ORDER = ['Meister', 'Facharbeiter', 'Helfer', 'Lehrling', 'Büro', 'Ohne Kategorie'];
  const katRows = [];
  for (const k of ORDER) {
    const g = kat.get(k);
    if (!g) continue;
    katRows.push([k, [...g.personen].map(([n, h]) => `${n} (${formatHours(h)})`).join(', '), formatHours(g.stunden)]);
  }
  if (katRows.length) {
    katRows.push(['Gesamt', '', formatHours(gesamt)]);
    heading('Stunden nach Kategorie', 30);
    table([{ label: 'Kategorie', w: 32 }, { label: 'Personen', w: CW - 54 }, { label: 'Stunden', w: 22, align: 'right' }], katRows, { boldLast: true });
  }

  // Maschinen (Rapporte)
  const masch = new Map();
  for (const { r } of list) {
    if (r.art !== 'rapport') continue;
    for (const m of r.maschinen || []) {
      const h = Number(String(m.stunden).replace(',', '.')) || 0;
      if (!m.bezeichnung && !h) continue;
      const key = (m.bezeichnung || '–').trim();
      masch.set(key, (masch.get(key) || 0) + h);
    }
  }
  if (masch.size) {
    const mRows = [...masch].map(([n, h]) => [n, formatHours(h || null)]);
    mRows.push(['Gesamt', formatHours([...masch.values()].reduce((a, b) => a + b, 0))]);
    heading('Maschinen und Fahrzeuge', 24);
    table([{ label: 'Maschine / Fahrzeug', w: CW - 30 }, { label: 'Stunden', w: 30, align: 'right' }], mRows, { boldLast: true });
  }

  // Materialliste: jede Zeile aus „Material und Geräte“ mit Datum
  const matRows = [];
  for (const { r } of list) {
    for (const line of (r.material || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
      matRows.push([line, formatDate(r.datum).slice(0, 6), ...(mehrereBaustellen ? [r.baustelle] : [])]);
    }
  }
  if (matRows.length) {
    heading('Materialliste (verbraucht)', 24);
    table(mehrereBaustellen
      ? [{ label: 'Material', w: CW - 66 }, { label: 'Datum', w: 20 }, { label: 'Baustelle', w: 46 }]
      : [{ label: 'Material', w: CW - 20 }, { label: 'Datum', w: 20 }], matRows);
  }

  const deckblattBis = doc.getNumberOfPages();
  const ranges = [{ von: 1, bis: deckblattBis, text: tagesbericht ? `Tagesbericht ${formatDate(von)}` : `Zusammenfassung ${titel} · ${formatDate(von)} – ${formatDate(bis)}` }];
  for (const { r, files } of list) {
    const start = doc.getNumberOfPages() + 1;
    await drawReport(doc, r, files, author, { neueSeite: true });
    ranges.push({ von: start, bis: doc.getNumberOfPages(), text: reportLabel(r) });
  }
  // Seitenhinweis nachtragen
  doc.setPage(seiteHinweis.page);
  font('normal', 10.5); color(MUTED);
  doc.text(tagesbericht
    ? `${list.length} ${list.length === 1 ? 'Baustelle' : 'Baustellen'} · Einzelheiten je Baustelle ab Seite ${deckblattBis + 1}`
    : `${formatDate(von)} bis ${formatDate(bis)} · ${arten} · Einzelberichte ab Seite ${deckblattBis + 1}`, M, seiteHinweis.y);
  fusszeilen(doc, ranges);
  doc.setProperties({ title: tagesbericht ? `Tagesbericht ${titel}` : `Zusammenfassung ${titel}`, author: author || '' });
  return doc.output('blob');
}

export function materialPdfName(titel, von, bis) {
  return `Materialliste_${slug(titel) || 'baustelle'}_${von}_bis_${bis}.pdf`;
}

// Materialliste aus Rapporten: Summe je Material (nach Gruppen), Aufstellung je Datum,
// Erwähnungen ohne Menge. liste aus materialListe() in verbrauch.js.
export async function buildMaterialPdf({ titel, von, bis, anzahl, liste, author }) {
  const { jsPDF } = await loadJsPdf();
  const doc = neuesPdf(jsPDF);
  const W = 210;
  const H = 297;
  const M = 16;
  const CW = W - 2 * M;
  const BOTTOM = H - 18;
  const color = (c) => doc.setTextColor(...c);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  let y = await briefkopf(doc, { W, M, font, color });
  const newPage = () => { doc.addPage(); y = M + 4; };
  const kurz = (d) => formatDate(d).slice(0, 6);

  y += 10;
  font('bold', 20); color(INK);
  const kopf = doc.splitTextToSize(`Materialliste – ${titel}`, CW);
  doc.text(kopf, M, y);
  y += 7 * kopf.length;
  font('normal', 10.5); color(MUTED);
  doc.text(`Verbautes und verbrauchtes Material aus ${anzahl} ${anzahl === 1 ? 'Rapport' : 'Rapporten'} · ${formatDate(von)} bis ${formatDate(bis)}`, M, y);
  y += 8;

  const heading = (text, need = 30) => {
    if (y + need > BOTTOM) newPage();
    y += 4;
    font('bold', 12); color(ACCENT);
    doc.text(text, M, y);
    y += 2;
    doc.setDrawColor(...ACCENT);
    doc.setLineWidth(0.4);
    doc.line(M, y, M + CW, y);
    doc.setLineWidth(0.2);
    y += 6;
  };

  // rows: Array aus Zellen oder { gruppe } für eine Zwischenzeile
  const table = (cols, rows) => {
    const head = () => {
      doc.setFillColor(...SOFT);
      doc.rect(M, y - 4.6, CW, 6.6, 'F');
      font('bold', 8); color(MUTED);
      let x = M;
      for (const c of cols) {
        doc.text(c.label, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += 6.6;
    };
    head();
    rows.forEach((row, ri) => {
      if (row.gruppe) {
        // Gruppe nicht allein unten auf der Seite
        if (y + 14 > BOTTOM) { newPage(); head(); }
        font('bold', 9); color(FIRMEN_GRUEN);
        doc.text(row.gruppe, M + 2, y + 0.6);
        y += 6;
        return;
      }
      font('normal', 9);
      const cells = row.map((cell, ci) => doc.splitTextToSize(String(cell ?? ''), cols[ci].w - 4).slice(0, 6));
      const h = Math.max(1, ...cells.map((c) => c.length)) * 4.2 + 2.4;
      if (y + h > BOTTOM) { newPage(); head(); font('normal', 9); }
      color(INK);
      let x = M;
      cells.forEach((lines, ci) => {
        const c = cols[ci];
        doc.text(lines, c.align === 'right' ? x + c.w - 2 : x + 2, y, { align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      });
      doc.setDrawColor(...LINE);
      doc.line(M, y + h - 4.2, M + CW, y + h - 4.2);
      y += h;
      if (rows[ri + 1]?.gruppe) y += 1;
    });
    y += 2;
  };

  const { summen, eintraege, ohneMenge } = liste;
  heading('Zusammenfassung nach Material');
  if (summen.length) {
    const rows = [];
    let gruppe = null;
    for (const s of summen) {
      if (s.gruppe !== gruppe) { gruppe = s.gruppe; rows.push({ gruppe }); }
      rows.push([s.name + (s.hinweis ? ` (${s.hinweis})` : ''), zahlText(s.menge), einheitText(s.menge, s.einheit),
        s.daten.map((d) => `${kurz(d.datum)} (${zahlText(d.menge)})`).join(', ')]);
    }
    table([{ label: 'Material', w: 64 }, { label: 'Menge', w: 18, align: 'right' }, { label: 'Einheit', w: 18 }, { label: 'Datum (Menge)', w: CW - 100 }], rows);
  } else {
    font('normal', 10); color(MUTED);
    doc.text('In diesen Rapporten ist kein Material mit Menge eingetragen.', M, y);
    y += 8;
  }

  if (eintraege.length) {
    heading('Aufstellung je Datum');
    let letztes = '';
    const rows = eintraege.map((e) => {
      const d = e.datum !== letztes ? formatDate(e.datum) : '';
      letztes = e.datum;
      return [d, e.original, e.name + (e.hinweis ? ` (${e.hinweis})` : ''), mengeText(e.menge, e.einheit)];
    });
    table([{ label: 'Datum', w: 22 }, { label: 'Eintrag im Rapport', w: 64 }, { label: 'Material', w: CW - 110 }, { label: 'Menge', w: 24, align: 'right' }], rows);
  }

  if (ohneMenge.length) {
    heading('Erwähnt, aber ohne Mengenangabe', 24);
    table([{ label: 'Datum', w: 22 }, { label: 'Eintrag im Rapport', w: CW - 22 }], ohneMenge.map((e) => [formatDate(e.datum), e.original]));
  }

  if (y + 16 > BOTTOM) newPage();
  y += 4;
  font('normal', 8.5); color(MUTED);
  const hinweis = doc.splitTextToSize('Zusammengestellt aus dem Feld „Material und Geräte“ der Rapporte. Mengen und Schreibweisen werden von der App erkannt und vereinheitlicht; '
    + 'der Originaltext steht in der Aufstellung je Datum. Bitte bei ungewöhnlichen Einträgen kurz gegenprüfen.', CW);
  doc.text(hinweis, M, y);

  fusszeilen(doc, [{ von: 1, bis: doc.getNumberOfPages(), text: `Materialliste ${titel} · ${formatDate(von)} – ${formatDate(bis)}` }]);
  doc.setProperties({ title: `Materialliste ${titel}`, author: author || '' });
  return doc.output('blob');
}
