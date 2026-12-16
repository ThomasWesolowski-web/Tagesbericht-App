// Admin-Korrekturen (ab 1.89.0, nur Administrator).
// Der Administrator kann Stunden, Personal, Material und „Was gemacht“ eines Berichts korrigieren,
// ohne dass sich der Bericht des Mitarbeiters ändert. Die Korrektur steht deshalb nicht im Bericht,
// sondern in einer eigenen Datei: korrekturen/korrekturen.json im Repo, auf dem Gerät im localStorage.
// So kann ein Mitarbeiter, der seinen Bericht später noch einmal hochlädt, sie nicht überschreiben.
//
// berichte: berichtId -> { felder: { mitarbeiter?, rapportPosten?, rapportAngefallen?, material?, taetigkeiten? },
//                          von, updatedAt, weg? }   (weg: true = Korrektur zurückgenommen)
// lohn:     stundenId -> { beginn, ende, pause, typ, von, updatedAt, weg? }
//           Korrektur der Mitarbeiter-Stunden nur für das Monats-PDF aller Mitarbeiter (Lohn).
// tage:     berichtId -> { bericht: {…ganzer Tagesbericht…}, von, updatedAt, weg? }   (ab 1.90.0)
//           Neue Tage, die nur der Administrator in der Tabelle anlegt. Sie sind keine echten Berichte:
//           kein Mitarbeiter (auch kein Kolonnenführer) bekommt sie, und es entstehen keine Stunden daraus.

import { entryHours } from './report.js';

const KEY = 'tagesberichte.korrekturen';

// Felder eines Berichts, die der Administrator in der Tabelle ändern kann
export const KORR_FELDER = ['mitarbeiter', 'rapportPosten', 'rapportAngefallen', 'material', 'taetigkeiten'];
// Felder einer Stunden-Zeile, die im Monats-PDF korrigiert werden können
export const LOHN_FELDER = ['beginn', 'ende', 'pause', 'typ'];

export function korrekturLokal() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY)) || {};
    return { berichte: d.berichte || {}, lohn: d.lohn || {}, tage: d.tage || {}, ausstehend: Boolean(d.ausstehend) };
  } catch {
    return { berichte: {}, lohn: {}, tage: {}, ausstehend: false };
  }
}

export function korrekturLokalSpeichern(d) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // ohne Speicher: bleibt bis zum Neustart im Speicher der Seite
  }
}

const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const leer = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
const gleichWert = (a, b) => (leer(a) && leer(b)) || gleich(a, b);

export function berichtKorrektur(id, d = korrekturLokal()) {
  const k = d.berichte[id];
  return k && !k.weg && k.felder && Object.keys(k.felder).length ? k : null;
}

// Bericht so, wie der Administrator ihn weitergibt (PDF, Zusammenfassung, Materialliste …).
// Ohne Korrektur kommt der Bericht unverändert zurück.
export function mitKorrektur(r, d = korrekturLokal()) {
  const k = r && berichtKorrektur(r.id, d);
  if (!k) return r;
  return { ...r, ...k.felder, adminKorrigiert: true };
}

// Neue Fassung eines Berichts speichern. Gespeichert wird nur, was sich vom Original unterscheidet;
// ist alles wieder wie geschrieben, wird die Korrektur zurückgenommen.
export function berichtKorrekturSetzen(original, fassung, von = '') {
  const d = korrekturLokal();
  const felder = {};
  for (const f of KORR_FELDER) {
    if (!(f in fassung)) continue;
    if (!gleichWert(fassung[f], original[f])) felder[f] = fassung[f];
  }
  const alt = d.berichte[original.id];
  const hatte = Boolean(berichtKorrektur(original.id, d));
  if (!Object.keys(felder).length) {
    if (!hatte) return false;
    d.berichte[original.id] = { weg: true, von, updatedAt: Date.now() };
  } else {
    if (alt && !alt.weg && gleich(alt.felder, felder)) return false;
    d.berichte[original.id] = { felder, von, updatedAt: Date.now() };
  }
  d.ausstehend = true;
  korrekturLokalSpeichern(d);
  return true;
}

export function lohnKorrektur(id, d = korrekturLokal()) {
  const k = d.lohn[id];
  return k && !k.weg ? k : null;
}

// Stunden-Zeile, wie sie im Monats-PDF aller Mitarbeiter steht
export function mitLohnKorrektur(e, d = korrekturLokal()) {
  const k = lohnKorrektur(e.id, d);
  if (!k) return e;
  const out = { ...e, lohnKorrigiert: true };
  for (const f of LOHN_FELDER) if (f in k) out[f] = k[f];
  return out;
}

// Mehrere Zeilen auf einmal: fassungen = [{ original, neu }]
export function lohnKorrekturSetzen(fassungen, von = '') {
  const d = korrekturLokal();
  let geaendert = false;
  const jetzt = Date.now();
  for (const { original, neu } of fassungen) {
    const k = {};
    for (const f of LOHN_FELDER) if (f in neu && !gleichWert(neu[f], original[f])) k[f] = neu[f];
    const alt = lohnKorrektur(original.id, d);
    if (!Object.keys(k).length) {
      if (!alt) continue;
      d.lohn[original.id] = { weg: true, von, updatedAt: jetzt };
    } else {
      const ohneMeta = alt ? Object.fromEntries(LOHN_FELDER.filter((f) => f in alt).map((f) => [f, alt[f]])) : null;
      if (ohneMeta && gleich(ohneMeta, k)) continue;
      d.lohn[original.id] = { ...k, von, updatedAt: jetzt };
    }
    geaendert = true;
  }
  if (geaendert) {
    d.ausstehend = true;
    korrekturLokalSpeichern(d);
  }
  return geaendert;
}

// ---------- Neue Tage nur beim Administrator ----------

export function adminTage(d = korrekturLokal()) {
  return Object.values(d.tage || {}).filter((t) => !t.weg && t.bericht?.id).map((t) => ({ ...t.bericht, adminTag: true, fremd: false }));
}

export function adminTagSetzen(bericht, von = '') {
  const d = korrekturLokal();
  const jetzt = Date.now();
  const { adminTag, fremd, dirty, syncError, ...rest } = bericht;
  d.tage[bericht.id] = { bericht: { ...rest, updatedAt: jetzt }, von, updatedAt: jetzt };
  d.ausstehend = true;
  korrekturLokalSpeichern(d);
}

export function adminTagLoeschen(id, von = '') {
  const d = korrekturLokal();
  if (!d.tage[id]) return;
  d.tage[id] = { weg: true, von, updatedAt: Date.now() };
  d.ausstehend = true;
  korrekturLokalSpeichern(d);
}

// Zwei Stände zusammenführen: pro Bericht bzw. Stunden-Zeile gewinnt die neuere Änderung
export function korrekturMischen(a = {}, b = {}) {
  const out = { ...a };
  for (const [id, e] of Object.entries(b || {})) {
    if (!out[id] || (e.updatedAt || 0) > (out[id].updatedAt || 0)) out[id] = e;
  }
  return out;
}

// ---------- Tabelle: Zeilen je Person ----------

export const personSchluessel = (e) => e.personId || `name:${(e.name || '').trim().toLowerCase()}`;

// Rapport-Posten einer Person im Tagesbericht (erster passender), sonst null
export function postenVon(r, e) {
  const k = personSchluessel(e);
  return (r.rapportPosten || []).find((p) => personSchluessel(p) === k) || null;
}

// Vergleich Fassung des Administrators mit dem Original, Zeile für Zeile (für die Markierung).
// Ergebnis: [{ e, alt, status: 'gleich'|'geaendert'|'neu'|'entfernt', felder: Set }]
export function zeilenVergleich(original, fassung) {
  const altListe = original.mitarbeiter || [];
  const neuListe = fassung.mitarbeiter || [];
  const zeilen = [];
  const gesehen = new Set();
  for (const e of neuListe) {
    const k = personSchluessel(e);
    gesehen.add(k);
    const alt = altListe.find((x) => personSchluessel(x) === k);
    if (!alt) { zeilen.push({ e, alt: null, status: 'neu', felder: new Set() }); continue; }
    const felder = new Set(['beginn', 'ende', 'pause'].filter((f) => !gleichWert(String(e[f] ?? ''), String(alt[f] ?? ''))));
    if (felder.size) felder.add('stunden');
    const pa = postenVon(original, alt);
    const pn = postenVon(fassung, e);
    if (!gleichWert(pa?.stunden ?? '', pn?.stunden ?? '')) felder.add('rapStunden');
    if (!gleichWert(pa?.arbeit ?? '', pn?.arbeit ?? '')) felder.add('rapArbeit');
    zeilen.push({ e, alt, status: felder.size ? 'geaendert' : 'gleich', felder });
  }
  for (const alt of altListe) {
    if (!gesehen.has(personSchluessel(alt))) zeilen.push({ e: alt, alt, status: 'entfernt', felder: new Set() });
  }
  return zeilen;
}

export const zeilenStunden = (e) => entryHours(e);
