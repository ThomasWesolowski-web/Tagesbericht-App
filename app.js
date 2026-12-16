import * as db from './db.js';
import { handbuchLaden } from './handbuch.js';
import { mindmapZeigen } from './mindmap.js';
import { prepareFile, formatBytes, MAX_FILE_BYTES, slug } from './media.js';
import {
  WETTER, newReport, newSite, newPerson, crewOf, entryHours, KATEGORIEN, kategorieOf, sortCrew, hoursByKategorie, workedHours, formatHours, formatDate, weekday, monthLabel, parseDate, toMarkdown, ARTEN, artLabel, EINHEITEN, einheitLabel, newPosition, newZeile, normPosition, zeileMenge, zeileLeer, positionSumme, positionLeer, positionMenge, aufmassSummen, formatMenge,
  ABRECHNUNG, MASCHINEN_VORSCHLAEGE, maschinenStunden, today, newId, GEWERKE, gewerkeText, rapportStunden, rapportZuViel, stundenAufteilung, rapportPostenOf,
} from './report.js';
import {
  buildPdf, pdfFileName, buildStundenPdf, stundenPdfName, buildStundenAllePdf, stundenAllePdfName, buildSammelPdf, sammelPdfName, buildMaterialPdf, materialPdfName,
} from './pdf.js';
import { materialListe, materialXlsx, mengeText, xlsxTabelle } from './verbrauch.js';
import {
  TYPEN, typLabel, hatZeiten, newStunde, stundenOf, personKey, kw, summe, sortStunden, monatLabel, shiftMonth, stundenAusTagesbericht, stundeGleich,
} from './stunden.js';
import {
  isConfigured, syncAll, syncReport, testConnection, deleteRemote, loadAdminConfig, saveAdminConfig, loadStundenRemote, loadStundenMonatAlle, namensSchluessel, meldeGeraet, ladeGeraete, setzeAdminFreigabe, urlaubAbgleichen, syncStunden, planNeuHolen,
} from './sync.js';
import { startI18n, SPRACHEN } from './i18n.js';
import { openMarkup } from './markup.js';
import { istTabelle, istAltesExcel, tabelleLesen, MAX_ZEILEN, MAX_SPALTEN } from './tabelle.js';
import { planReportId, planTauglich, istPdf, pdfSeiten, pdfDokument, planQuelle, formenSkalieren, pinNummern } from './plaene.js';
import { openFotoAufmass, neuesFotoAufmass, alsPositionen, kurzfassung } from './fotoaufmass.js';
import { raumKurz } from './raumgeometrie.js';
import { wetterHolen } from './wetter.js';
import { zusammenfuegen, erwartetePersonen, tagStatus, gleicherName } from './kolonne.js';
import { mitKorrektur, berichtKorrektur, berichtKorrekturSetzen, KORR_FELDER, zeilenVergleich, postenVon, personSchluessel, mitLohnKorrektur, lohnKorrektur, lohnKorrekturSetzen, adminTage, adminTagSetzen, adminTagLoeschen } from './korrektur.js';
import { ablageMoeglich, ablageOrdner, ablageWaehlen, inAblageSpeichern, sichererName } from './ablage.js';
import { istAbgerechnet, abgerechnetSetzen, abrechnungLokal } from './abrechnung.js';
import { GEGEN, ANLAESSE, ANREDE, bedenkenFehlt, fristVorschlag, textDazu, textWeg } from './bedenken.js';
import {
  STATUS, feiertageBW, feiertag, istWochenende, arbeitstage, monatsRaster, neuerAntrag, zeitraumText, plusTage,
  urlaubLokal, urlaubLokalSpeichern, antragMerken, gehoertZu, arbeitstageOhneBetrieb, ereignisTermine, WIEDERHOLUNG,
} from './urlaub.js';
import {
  GEWERK_REIHE, gewerkVon, gewerkKurz, gewerkFarbe, TAGE_KURZ, montagVon, kurzDatum, istArbeitstag, tageZwischen, plusArbeitstage, naechsterArbeitstag,
  arbeitstageIn, neuerAbschnitt, neuerAuftrag, VORLAGEN, abschnitteAusVorlage, abschnitteSortiert, auftragVon, auftragBis, geruestInfo, verschieben,
  planPersonen, planRechnen, abschnittKonflikte, konfliktText, zeitplanLokal, alleAuftraege, auftragSpeichern, auftragLoeschen, STUNDEN_TAG, GRUND_WOCHEN,
} from './zeitplan.js';

const APP_VERSION = '1.90.1';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');
const appbar = $('#appbar');

let settings = db.loadSettings();

// Ansicht: automatisch wie das Handy, oder fest hell bzw. dunkel
const ANSICHTEN = [{ id: 'auto', label: 'Automatisch' }, { id: 'hell', label: 'Hell' }, { id: 'dunkel', label: 'Dunkel' }];
function ansichtAnwenden() {
  const t = settings.ansicht === 'hell' || settings.ansicht === 'dunkel' ? settings.ansicht : null;
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  // Farbe der Statusleiste passend setzen
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dunkel = m.media.includes('dark');
    m.content = t ? (t === 'dunkel' ? '#14171b' : '#f5f2ed') : (dunkel ? '#14171b' : '#f5f2ed');
  });
}
ansichtAnwenden();
startI18n(settings.lang || 'de');

// iPhone: Die Leisten unten (Speichern/Abbrechen, Reiter) bleiben fest am unteren Rand. Das
// Verschieben nach den Maßen des sichtbaren Bereichs (1.39.3) hob sie am iPhone mitten ins Bild,
// weil Safari die Höhe nach dem Schließen der Tastatur falsch meldet. Jetzt werden sie nur
// ausgeblendet, solange in ein Textfeld getippt wird, damit sie nicht über der Tastatur hängen.
(() => {
  const tippt = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=file]):not([type=date]):not([type=time]):not([type=month]):not([type=range]), textarea, [contenteditable="true"]');
  window.addEventListener('focusin', (e) => {
    if (tippt(e.target)) document.documentElement.classList.add('tastatur-offen');
  });
  window.addEventListener('focusout', () => {
    setTimeout(() => {
      if (tippt(document.activeElement)) return;
      document.documentElement.classList.remove('tastatur-offen');
      // Safari zieht die Seite nach dem Schließen der Tastatur nicht immer zurück
      window.scrollTo(window.scrollX, window.scrollY);
    }, 100);
  });
})();

// Antippen eines ausgefüllten Feldes markiert den Inhalt, damit man gleich drüberschreiben kann
// (Tomeks Wunsch 1.62.0). Nur einzeilige Felder, keine Freitexte (textarea). Ein zweites Antippen
// setzt wie gewohnt den Cursor. Safari hebt die Markierung beim Loslassen wieder auf, deshalb
// das Loslassen direkt nach dem Antippen abfangen und erst danach markieren.
(() => {
  const markierbar = (el) => el?.matches?.('input[type=text], input[type=number], input[type=search], input[type=tel], input[type=email], input[type=url], input:not([type])') && !el.readOnly && !el.disabled;
  const markieren = (el) => {
    if (document.activeElement !== el || !el.value) return;
    try { el.setSelectionRange(0, el.value.length); } catch { el.select(); }
  };
  window.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!markierbar(el) || !el.value) return;
    const loslassen = (ev) => ev.preventDefault();
    el.addEventListener('mouseup', loslassen, { once: true });
    setTimeout(() => el.removeEventListener('mouseup', loslassen), 500);
    setTimeout(() => markieren(el), 0);
    setTimeout(() => markieren(el), 80);
  });
})();
let objectUrls = [];
let drafts = new Map(); // neue Berichte, die erst beim ersten Tippen gespeichert werden
let syncing = false;
let installPrompt = null;

// ---------- Hilfsfunktionen ----------

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function objectUrl(blob) {
  const url = URL.createObjectURL(blob);
  objectUrls.push(url);
  return url;
}

function releaseUrls() {
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
}

let toastTimer;
// Bricht mit Fehler ab, wenn ein Schritt (z. B. Speichern auf dem Handy) zu lange hängt
function zeitlimit(versprechen, ms) {
  let uhr;
  return Promise.race([
    versprechen,
    new Promise((_, reject) => { uhr = setTimeout(() => reject(new Error('dauert zu lange')), ms); }),
  ]).finally(() => clearTimeout(uhr));
}

function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function hideToast() {
  clearTimeout(toastTimer);
  $('#toast').classList.remove('show');
}

function timeLabel(ts) {
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `heute ${hm}` : `${d.toLocaleDateString('de-DE')} ${hm}`;
}

const ICON = {
  cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.5 4.5 0 0 1-.5 9.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 15V10m0 0-2.2 2.2M12 10l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sync: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="19" r="1.8" fill="currentColor"/></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  mindmap: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="4.5" cy="5" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="19.5" cy="5" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="4.5" cy="19" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="19.5" cy="19" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.8 10 6 6.4M14.2 10 18 6.4M9.8 14 6 17.6M14.2 14 18 17.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3v5h5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  save: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 17v3h14v-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="9.8" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  people: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.8a3.2 3.2 0 0 1 0 6.4M18 14.2c1.8.8 3 2.7 3 4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v6M12 7.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

function syncPill(r) {
  if (r.syncError && r.dirty) return '<span class="pill error">Fehler</span>';
  if (!isConfigured(settings)) return '<span class="pill local">Nur lokal</span>';
  if (r.dirty) return '<span class="pill pending">Offen</span>';
  return '<span class="pill ok">Hochgeladen</span>';
}

// ---------- Router ----------

async function route() {
  // Neue Version liegt bereit: beim Wechsel auf eine andere Seite einspielen
  if (neueVersion && !/^#\/(bericht|neu)/.test(location.hash)) {
    location.reload();
    return;
  }
  releaseUrls();
  closeMenu();
  $$('.sheet-backdrop, .pdf-view').forEach((el) => el.remove());
  document.body.classList.remove('no-scroll');
  document.body.classList.remove('editing', 'at-pc');
  const hash = location.hash || '#/';
  if (hash !== '#/einstellungen') syncEntsperrt = false;
  $$('.tabbar a[data-tab]').forEach((a) => a.classList.toggle('active',
    (a.dataset.tab === 'list' && hash === '#/')
    || (a.dataset.tab === 'sites' && (hash.startsWith('#/baustelle') || hash.startsWith('#/zeitplan')))
    || (a.dataset.tab === 'hours' && (hash === '#/stunden' || hash === '#/urlaub' || hash === '#/tagesberichte' || hash.startsWith('#/tag/') || hash.startsWith('#/kolonne/')))
    || (a.dataset.tab === 'aufmass' && hash.startsWith('#/aufmass'))
    || (a.dataset.tab === 'settings' && (hash === '#/einstellungen' || hash === '#/personal' || hash === '#/handbuch' || hash === '#/mindmap'))));
  leisteFormen();

  if (hash === '#/aufmass/neu') {
    const r = { ...newReport(), art: 'aufmass' };
    drafts.set(r.id, r);
    location.replace(`#/bericht/${r.id}`);
    return;
  }
  // Neuer Tagesbericht (nur noch aus dem Reiter Stunden): Art steht fest, Datum optional
  const neuTb = /^#\/neu-tb(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(hash);
  if (neuTb) {
    const r = { ...newReport(), art: 'tagesbericht', stundenAusBericht: true, ...(neuTb[1] ? { datum: neuTb[1] } : {}) };
    // weitere Baustelle am selben Tag: Wetter und Personal vom Tag übernehmen, Zeiten neu eintragen
    const tag = neuTb[1] ? (await tagBerichte(neuTb[1]))[0] : null;
    // Seit 1.87.0 schreibt jeder seinen eigenen Tagesbericht: Personal ist nur das angemeldete Konto
    const ich = await ichAlsPerson();
    // Vorgabe 07:00–16:00 mit 30 min Pause; bei einer weiteren Baustelle am selben Tag Zeiten leer
    if (ich) r.mitarbeiter = [{ ...ich, beginn: tag ? '' : '07:00', ende: tag ? '' : '16:00', pause: tag ? '' : 30 }];
    if (tag) Object.assign(r, { wetter: [...(tag.wetter || [])], temperatur: tag.temperatur || '', wetterAuto: tag.wetterAuto || null });
    drafts.set(r.id, r);
    location.replace(`#/bericht/${r.id}`);
    return;
  }
  if (hash === '#/neu') {
    const r = newReport();
    drafts.set(r.id, r);
    location.replace(`#/bericht/${r.id}`);
    return;
  }
  seitenMerken(hash);
  kolonnenSicht = isAdmin() || await istKolonnenfuehrer();
  await seiteZeigen(hash);
  zurueckKnopf(hash);
}

function seiteZeigen(hash) {
  const m = /^#\/bericht\/(.+)$/.exec(hash);
  if (m) return renderEditor(decodeURIComponent(m[1]));
  const site = /^#\/baustelle\/(.+)$/.exec(hash);
  if (site) return renderSiteEditor(decodeURIComponent(site[1]));
  const auftrag = /^#\/zeitplan\/(.+)$/.exec(hash);
  if (auftrag) return renderAuftragEditor(decodeURIComponent(auftrag[1]));
  if (hash === '#/baustellen') return renderSites();
  if (hash === '#/zeitplan') return renderZeitplan();
  if (hash === '#/stunden') return renderStunden();
  const tag = /^#\/tag\/(\d{4}-\d{2}-\d{2})(?:\/(.+))?$/.exec(hash);
  if (tag) return renderTag(tag[1], tag[2] ? decodeURIComponent(tag[2]) : null);
  if (hash === '#/urlaub') return renderUrlaub();
  if (hash === '#/tagesberichte') return renderKolonne();
  const kol = /^#\/kolonne\/(\d{4}-\d{2}-\d{2})$/.exec(hash);
  if (kol) return renderKolonnenTag(kol[1]);
  if (hash === '#/personal') return renderPeople();
  const at = /^#\/admin-tabelle(?:\/(.+))?$/.exec(hash);
  if (at) return renderAdminTabelle(at[1] ? decodeURIComponent(at[1]) : null);
  const lohn = /^#\/lohn\/(\d{4}-\d{2})$/.exec(hash);
  if (lohn) return renderLohn(lohn[1]);
  if (hash === '#/einstellungen') return renderSettings();
  if (hash === '#/handbuch') return renderHandbuch();
  if (hash === '#/mindmap') return renderMindmap();
  if (hash === '#/aufmass') return renderAufmassWahl();
  if (hash === '#/aufmass/liste') return renderList({ aufmass: true });
  if (hash === '#/alte-tagesberichte') return renderList({ alteTb: true });
  return renderList();
}

// Verlauf der besuchten Seiten, damit „Zurück“ immer eine Ebene zurückspringt.
const seitenVerlauf = [];
function seitenMerken(hash) {
  if (seitenVerlauf[seitenVerlauf.length - 1] === hash) return;
  if (seitenVerlauf[seitenVerlauf.length - 2] === hash) seitenVerlauf.pop();
  else seitenVerlauf.push(hash);
  if (seitenVerlauf.length > 30) seitenVerlauf.shift();
}

// Seiten ohne eigenen Zurück-Knopf (Baustellen, Stunden, Einstellungen) bekommen einen.
function zurueckKnopf(hash) {
  if (hash === '#/' || $('#back', appbar)) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.id = 'back';
  btn.setAttribute('aria-label', 'Zurück');
  btn.innerHTML = ICON.back;
  btn.onclick = () => {
    const vorher = seitenVerlauf.slice(0, -1).reverse().find((h) => h !== hash && !/^#\/(neu|aufmass\/neu|bericht\/)/.test(h));
    location.hash = vorher || '#/';
  };
  appbar.prepend(btn);
}

// ---------- Aufmaß: Auswahl ----------

// Reiter Aufmaß: Aufmaß mit Positionen (hier in der App) oder Raumaufmaß (eigener Teil unter raumaufmass/)
function renderAufmassWahl() {
  appbar.innerHTML = '<h1>Aufmaß</h1>';
  view.innerHTML = `
    <div class="pick-list aufmass-wahl">
      <a class="pick" href="#/aufmass/liste">${ICON.doc}<span><b>Aufmaß mit Positionen</b><small>Länge × Breite, Foto-Aufmaß, Laibungen</small></span></a>
      <a class="pick" href="raumaufmass/?aus=berichte">${ICON.plan}<span><b>Raumaufmaß</b><small>Grundriss zeichnen, Flächen, Material</small></span></a>
    </div>`;
}

// ---------- Übersicht ----------

async function renderList({ aufmass = false, alteTb = false } = {}) {
  const alle = await db.allReports();
  const pending = alle.filter((r) => r.dirty).length;
  // Tagesberichte stehen seit 1.86.0 im Reiter Stunden; hier nur Rapporte und Bedenkenanmeldungen
  const reports = alle.filter((r) => (aufmass ? r.art === 'aufmass'
    : alteTb ? istTb(r) && !r.stundenAusBericht
    : r.art === 'rapport' || r.art === 'bedenken'));
  const alteAnzahl = aufmass || alteTb ? 0 : alle.filter((r) => istTb(r) && !r.stundenAusBericht).length;
  const configured = isConfigured(settings);

  appbar.innerHTML = `
    <h1>${aufmass ? 'Aufmaß' : alteTb ? 'Ältere Tagesberichte' : 'Berichte'}</h1>
    ${aufmass ? '' : `<button class="icon-btn" id="sum-btn" aria-label="Zusammenfassung als PDF">${ICON.doc}</button>`}
    <button class="icon-btn ${syncing ? 'spin' : ''}" id="sync-btn" aria-label="Jetzt hochladen">
      ${configured ? ICON.sync : ICON.cloud}
      ${pending && configured ? `<span class="badge">${pending}</span>` : ''}
    </button>`;
  $('#sync-btn').onclick = () => (configured ? runSync(true) : (location.hash = '#/einstellungen'));
  if (!aufmass) $('#sum-btn').onclick = () => openZusammenfassung();

  // Kennzahlen: Stunden diese Woche, Berichte diesen Monat, offene Uploads
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const weekHours = reports
    .filter((r) => parseDate(r.datum) >= monday)
    .reduce((sum, r) => sum + (workedHours(r) || 0), 0);
  const monthCount = reports.filter((r) => {
    const d = parseDate(r.datum);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;

  const files = await Promise.all(reports.map((r) => db.filesFor(r.id)));
  const fileCount = new Map(reports.map((r, i) => [r.id, files[i].length]));

  let html = installBanner();
  if (!configured && reports.length) {
    html += `<div class="banner">${ICON.info}<div>Deine Berichte liegen bisher nur auf diesem Handy. <a href="#/einstellungen">Sync einrichten</a>, damit sie auch im Repo gesichert werden.</div></div>`;
  }

  if (!reports.length && aufmass) {
    view.innerHTML = html + `
      <div class="empty">
        <h2>Noch kein Aufmaß</h2>
        <p>Positionen mit Länge und Breite erfassen, die Mengen rechnet die App selbst aus. Fotos können angehängt werden.</p>
        <a class="btn primary" href="#/aufmass/neu">Erstes Aufmaß anlegen</a>
      </div>`;
    bindInstall();
    return;
  }
  if (!reports.length) {
    view.innerHTML = html + `
      <div class="empty">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <rect x="28" y="16" width="64" height="88" rx="10" fill="var(--surface)" stroke="var(--line)" stroke-width="3"/>
          <rect x="40" y="34" width="40" height="6" rx="3" fill="var(--accent)"/>
          <rect x="40" y="50" width="34" height="5" rx="2.5" fill="var(--line)"/>
          <rect x="40" y="62" width="40" height="5" rx="2.5" fill="var(--line)"/>
          <rect x="40" y="74" width="26" height="5" rx="2.5" fill="var(--line)"/>
          <circle cx="88" cy="88" r="16" fill="var(--accent)"/>
          <path d="M88 80v16M80 88h16" stroke="var(--accent-ink)" stroke-width="3.5" stroke-linecap="round"/>
        </svg>
        <h2>Noch keine Rapporte</h2>
        <p>Hier stehen Rapporte und Bedenkenanmeldungen. Tagesberichte schreibst du im Reiter Stunden, daraus entstehen auch die Stunden.</p>
        <a class="btn primary" href="#/neu">Rapport anlegen</a>
        <a class="btn soft" href="#/neu-tb" style="margin-top:10px">Tagesbericht im Reiter Stunden</a>
        ${alteAnzahl ? `<a class="btn ghost" href="#/alte-tagesberichte" style="margin-top:10px">Ältere Tagesberichte (${alteAnzahl})</a>` : ''}
      </div>`;
    bindInstall();
    return;
  }

  html += aufmass ? `
    <label class="search">${ICON.search}<input id="search" type="search" placeholder="Baustelle, Position …" autocomplete="off"></label>
    <div id="list"></div>
    <a class="fab" href="#/aufmass/neu">${ICON.plus}<span>Neues Aufmaß</span></a>` : `
    <div class="stats">
      <div class="stat"><b>${formatHours(weekHours).replace(' h', '')}</b><span>Stunden diese Woche</span></div>
      <div class="stat"><b>${monthCount}</b><span>Berichte im ${monthLabel(new Date().toISOString().slice(0, 10)).split(' ')[0]}</span></div>
      <div class="stat ${pending && configured ? 'attention' : ''}"><b>${configured ? pending : '–'}</b><span>${configured ? 'nicht hochgeladen' : 'Sync aus'}</span></div>
    </div>
    ${alteTb ? '' : `<a class="banner tb-hinweis" href="#/stunden">${ICON.clock}<div>Tagesberichte schreibst du jetzt im Reiter „Stunden“. Daraus entstehen auch die Stunden.</div></a>`}
    <label class="search">${ICON.search}<input id="search" type="search" placeholder="Baustelle, Arbeiten, Personal …" autocomplete="off"></label>
    <div id="list"></div>
    ${alteAnzahl ? `<a class="btn ghost block" href="#/alte-tagesberichte" style="margin-top:16px">${ICON.doc} Ältere Tagesberichte (${alteAnzahl})</a>` : ''}
    ${alteTb ? '' : `<a class="fab" href="#/neu">${ICON.plus}<span>Neuer Bericht</span></a>`}`;
  view.innerHTML = html;
  bindInstall();

  const listEl = $('#list');
  const draw = (q) => {
    const needle = q.trim().toLowerCase();
    const shown = needle
      ? reports.filter((r) => [r.baustelle, r.auftrag, r.taetigkeiten, r.material, r.bemerkungen, r.personal, ...(r.mitarbeiter || []).map((e) => e.name), ...(r.positionen || []).map((p) => p.bezeichnung), formatDate(r.datum)]
        .join(' ').toLowerCase().includes(needle))
      : reports;
    if (!shown.length) {
      listEl.innerHTML = '<p class="empty">Nichts gefunden.</p>';
      return;
    }
    let out = '';
    let month = '';
    const abr = abrechnungLokal();
    for (const r of shown) {
      const label = monthLabel(r.datum);
      if (label !== month) {
        if (month) out += '</div>';
        const monthHours = shown.filter((x) => monthLabel(x.datum) === label).reduce((s, x) => s + (workedHours(x) || 0), 0);
        out += `<div class="month"><span>${label}</span><span>${aufmass ? '' : formatHours(monthHours)}</span></div><div class="card-list">`;
        month = label;
      }
      const d = parseDate(r.datum);
      const n = fileCount.get(r.id);
      const preview = aufmass
        ? (r.positionen || []).map((p) => p.bezeichnung).filter(Boolean).join(', ')
        : r.art === 'bedenken' ? [r.auftraggeber, (r.bdSachverhalt || '').split('\n')[0]].filter(Boolean).join(': ')
        : (r.taetigkeiten || r.bemerkungen || '').split('\n')[0];
      const rechts = aufmass ? aufmassSummen(r).map((s) => `${formatMenge(s.menge)} ${s.label}`).join('<br>') : r.art === 'bedenken' ? '' : formatHours(workedHours(r));
      out += `
        <a class="rcard" href="#/bericht/${encodeURIComponent(r.id)}">
          <div class="date"><b>${d.getDate()}</b><span>${weekday(r.datum).slice(0, 2)}</span></div>
          <div class="body">
            <div class="title ${r.baustelle ? '' : 'muted'}">${esc(r.baustelle || 'Ohne Baustelle')}</div>
            ${preview ? `<div class="preview">${esc(preview)}</div>` : ''}
            <div class="meta">${r.art === 'rapport' ? '<span class="pill art">Rapport</span>' : r.art === 'bedenken' ? '<span class="pill art bedenken">Bedenken</span>' : ''}${r.fremd && r.erstelltVon ? `<span class="pill von">von ${esc(r.erstelltVon)}</span>` : ''}${syncPill(r)}${n ? `<span>${ICON.clip} ${n}</span>` : ''}${r.art === 'rapport' && isAdmin() ? abgSchalter(r.id, istAbgerechnet(r.id, abr)) : ''}</div>
          </div>
          <div class="hours">${rechts}</div>
        </a>`;
    }
    listEl.innerHTML = out + '</div>';
  };
  draw('');
  $('#search').addEventListener('input', (e) => draw(e.target.value));
  // Schieber „Abgerechnet“ auf der Karte: umschalten statt den Bericht öffnen
  listEl.addEventListener('click', (e) => {
    const s = e.target.closest('.abg');
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    abgerechnetUmschalten([s.dataset.abg], s.getAttribute('aria-checked') !== 'true');
    s.setAttribute('aria-checked', istAbgerechnet(s.dataset.abg));
  });
}

// ---------- Abgerechnete Rapporte (nur Administrator) ----------

function abgSchalter(id, an) {
  return `<span class="abg" role="switch" tabindex="0" data-abg="${esc(id)}" aria-checked="${an}"><i></i>Abgerechnet</span>`;
}

function abgerechnetUmschalten(ids, an) {
  if (!ids.length) return;
  abgerechnetSetzen(ids, an, settings.author || '');
  const n = ids.length;
  toast(an ? (n === 1 ? 'Als abgerechnet markiert.' : `${n} Rapporte als abgerechnet markiert.`)
    : (n === 1 ? 'Wieder als offen markiert.' : `${n} Rapporte wieder als offen markiert.`));
  if (isConfigured(settings)) scheduleAutoSync(1500);
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function installBanner() {
  if (isStandalone() || localStorage.getItem('tagesberichte.installHidden')) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const how = installPrompt
    ? '<button class="btn soft" id="install-btn" style="margin-top:8px;min-height:38px;padding:8px 14px">Jetzt installieren</button>'
    : ios
      ? 'Tippe in Safari auf <b>Teilen</b> und dann <b>„Zum Home-Bildschirm“</b>.'
      : 'Öffne das Browser-Menü und wähle <b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b>.';
  return `<div class="banner" id="install-banner">${ICON.info}<div style="flex:1">Als App auf dem Home-Bildschirm funktioniert alles am besten, auch offline. ${how}</div>
    <button class="icon-btn" id="install-hide" aria-label="Hinweis schließen" style="width:32px;height:32px;margin:-6px -6px 0 0">${ICON.x}</button></div>`;
}

function bindInstall() {
  const hide = $('#install-hide');
  if (hide) hide.onclick = () => { localStorage.setItem('tagesberichte.installHidden', '1'); $('#install-banner').remove(); };
  const btn = $('#install-btn');
  if (btn) btn.onclick = async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $('#install-banner')?.remove(); };
}

// ---------- Bericht bearbeiten ----------

async function renderEditor(id) {
  const stored = drafts.get(id) || (await db.getReport(id));
  if (!stored) {
    toast('Bericht nicht gefunden.');
    location.replace('#/');
    return;
  }
  // Es wird an einer Kopie gearbeitet; gespeichert wird erst mit „Speichern“.
  const report = structuredClone(stored);
  report.mitarbeiter = structuredClone(crewOf(report));
  report.abrechnung ||= 'regie';
  report.maschinen ||= [];
  report.rapportPosten ||= [];
  report.unterschrift ||= null;
  const isDraft = drafts.has(id);
  document.body.classList.add('editing');

  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small"><span id="head-title">${isDraft ? (report.art === 'aufmass' ? 'Neues Aufmaß' : report.art === 'bedenken' ? 'Neue Bedenkenanmeldung' : report.art === 'tagesbericht' ? 'Neuer Tagesbericht' : 'Neuer Bericht') : artLabel(report)}</span><span class="sub" id="head-date">${weekday(report.datum)}, ${formatDate(report.datum)}</span></h1>
    <button class="icon-btn" id="menu-btn" aria-label="Mehr">${ICON.more}</button>`;
  const wetterChips = WETTER.map((w) =>
    `<button type="button" class="chip" data-wetter="${w.id}" aria-pressed="${report.wetter.includes(w.id)}">${w.icon} ${w.label}</button>`).join('');

  view.innerHTML = `
    <div class="sync-line" id="sync-state"></div>
    <form id="form" autocomplete="off" onsubmit="return false">
      <section class="section">
        <h2>Allgemein</h2>
        <div class="seg" id="art-seg" role="radiogroup" aria-label="Art" hidden>${ARTEN.filter((a) => a.id !== 'bedenken').map((a) =>
          `<button type="button" role="radio" data-art="${a.id}" aria-checked="${report.art === a.id}">${a.label}</button>`).join('')}</div>
        <label class="field"><span>Datum</span><input type="date" data-field="datum" value="${esc(report.datum)}" required></label>
        <div class="field"><span>Baustelle</span><button type="button" class="site-pick" id="site-pick"></button></div>
        <label class="field"><span>Auftragsnummer</span><input type="text" data-field="auftrag" value="${esc(report.auftrag)}" placeholder="optional"></label>
        <label class="field aufmass-only"><span>Auftraggeber</span><input type="text" data-field="auftraggeber" value="${esc(report.auftraggeber || '')}" placeholder="optional"></label>
        <label class="field aufmass-only"><span>Art der Arbeit</span><input type="text" data-field="arbeitsart" value="${esc(report.arbeitsart || '')}" placeholder="z. B. Putz außen"></label>
      </section>

      ${bedenkenHtml(report)}

      <section class="section bericht-only">
        <h2>Personal und Arbeitszeit <span class="h-right" id="hours"></span></h2>
        <div id="crew" class="crew-list"></div>
        <div id="crew-sum" class="crew-sum"></div>
        <button type="button" class="btn soft block" id="add-crew">${ICON.plus} Personal hinzufügen</button>
      </section>

      <section class="section tagesbericht-only" id="rp-section">
        <h2>Rapportstunden <span class="h-right" id="rp-sum"></span></h2>
        <p class="hint" style="margin-top:0">Sind heute Rapportstunden (Regie) angefallen? Diese Stunden stehen im Bericht getrennt von den normalen Stunden.</p>
        <div class="seg" id="rp-seg" role="radiogroup" aria-label="Rapportstunden angefallen">
          <button type="button" role="radio" data-rp="nein" aria-checked="${report.rapportAngefallen === false}">Nein</button>
          <button type="button" role="radio" data-rp="ja" aria-checked="${report.rapportAngefallen === true}">Ja</button></div>
        <div id="rp-box"></div>
      </section>

      <section class="section rapport-only">
        <h2>Abrechnung</h2>
        <div class="seg" id="abr-seg" role="radiogroup" aria-label="Abrechnung">${ABRECHNUNG.map((a) =>
          `<button type="button" role="radio" data-abr="${a.id}" aria-checked="${report.abrechnung === a.id}">${a.label}</button>`).join('')}</div>
      </section>

      <section class="section rapport-only">
        <h2>Maschinen und Fahrzeuge <span class="h-right" id="masch-sum"></span></h2>
        <div id="maschinen" class="masch-list"></div>
        <div class="chips" id="masch-quick">${MASCHINEN_VORSCHLAEGE.map((m) =>
          `<button type="button" class="chip" data-masch="${esc(m)}">${ICON.plus} ${esc(m)}</button>`).join('')}
          <button type="button" class="chip" data-masch="">${ICON.plus} Andere Maschine</button></div>
      </section>

      <section class="section bericht-only">
        <h2>Wetter</h2>
        <div class="chips" id="wetter">${wetterChips}</div>
        <label class="field" style="margin-top:12px;max-width:160px"><span>Temperatur (°C)</span><input type="number" inputmode="decimal" data-field="temperatur" value="${esc(report.temperatur)}" placeholder="z. B. 14"></label>
        <button type="button" class="btn soft block" id="wetter-holen">${ICON.pin} Wetter vom Standort holen</button>
        <div class="hint wetter-info" id="wetter-info"></div>
      </section>

      <section class="section bericht-only">
        <h2>Ausgeführte Arbeiten</h2>
        ${gewerkeHtml(report, 'gw')}
        <label class="field"><textarea data-field="taetigkeiten" placeholder="Was wurde heute gemacht?" rows="4">${esc(report.taetigkeiten)}</textarea></label>
      </section>

      <section class="section bericht-only">
        <h2>Material und Geräte</h2>
        <label class="field"><textarea data-field="material" placeholder="Verbrauchtes Material, eingesetzte Maschinen …" rows="3">${esc(report.material)}</textarea></label>
      </section>

      <section class="section aufmass-only">
        <h2>Aufmaß <span class="h-right" id="am-sum-kurz"></span></h2>
        <div id="positionen" class="am-list"></div>
        <button type="button" class="btn soft block" id="add-pos">${ICON.plus} Position hinzufügen</button>
        <div id="fa-karten" class="fa-karten"></div>
        <label class="btn ghost block fa-start">${ICON.camera} Foto-Aufmaß
          <input class="file-input" type="file" accept="image/*" id="fa-foto"></label>
        <p class="hint">Foto-Aufmaß: zwei bekannte Maße im Foto markieren, dann Flächen, Öffnungen und Strecken antippen. Die Maße sind nur ungefähr.</p>
        <div id="ra-karten" class="ra-karten"></div>
        <div id="am-summen" class="crew-sum"></div>
      </section>

      <section class="section ohne-bedenken">
        <h2>Bemerkungen</h2>
        <label class="field"><textarea data-field="bemerkungen" placeholder="Behinderungen, Mängel, Absprachen, besondere Vorkommnisse …" rows="3">${esc(report.bemerkungen)}</textarea></label>
      </section>

      <section class="section sign-only">
        <h2 id="sign-titel">${signTitel(report)}</h2>
        <div id="sign-box"></div>
      </section>

      <section class="section" id="plan-section" hidden>
        <h2>Pläne <span class="h-right" id="plan-sum"></span></h2>
        <p class="hint" style="margin-top:0">Bearbeitete Flächen im Plan einzeichnen und Fotos als Pin an die Stelle setzen, an der sie entstanden sind.</p>
        <div id="plan-markierungen" class="pm-liste"></div>
        <button type="button" class="btn soft block" id="plan-neu">${ICON.plan} Im Plan markieren</button>
      </section>

      <section class="section">
        <h2>Fotos und Dokumente <span class="h-right" id="file-sum"></span></h2>
        <div class="attach-actions">
          <label class="btn soft">${ICON.camera} Kamera
            <input class="file-input" type="file" accept="image/*" capture="environment" id="cam"></label>
          <label class="btn ghost">${ICON.clip} Datei
            <input class="file-input" type="file" multiple id="pick"></label>
        </div>
        <p class="hint">Fotos werden automatisch verkleinert. Dateien bis 25 MB.</p>
        <div class="thumbs" id="thumbs"></div>
      </section>
    </form>
    ${isDraft ? '' : `<button class="btn soft block" id="pdf-btn">${ICON.share} Als PDF teilen</button>`}
    ${isDraft ? '' : `<button class="btn danger del" id="delete-btn">${ICON.trash} ${report.art === 'aufmass' ? 'Aufmaß' : 'Bericht'} löschen</button>`}
    <div class="savebar"><div class="savebar-inner">
      <button class="btn ghost" id="cancel-btn">Abbrechen</button>
      <button class="btn primary" id="save-btn">Speichern</button>
    </div></div>`;

  if (isAdmin() && !isDraft && (report.art === 'rapport' || istTb(report))) {
    const k = berichtKorrektur(report.id);
    $('#form', view).insertAdjacentHTML('afterbegin', `<div class="banner at-banner">${ICON.info}<div>
      ${k ? '<b>Admin-Korrektur vorhanden.</b> PDF und Zusammenfassung zeigen deine korrigierte Fassung. Unten siehst du, was geschrieben wurde.'
        : `Korrekturen, die ${report.fremd ? esc(report.erstelltVon || 'der Mitarbeiter') : 'der Mitarbeiter'} nicht sehen soll, machst du in der Tabelle. Was du hier unten änderst, ändert den Bericht selbst.`}
      <a class="btn primary block" href="#/admin-tabelle/${encodeURIComponent(report.id)}" style="margin-top:8px">${ICON.doc} Als Admin bearbeiten (Tabelle)</a></div></div>`);
  }
  if (report.fremd && !isAdmin() && !isDraft) {
    $('.savebar', view).hidden = true;
    $('#delete-btn', view)?.remove();
    $('#form', view).insertAdjacentHTML('afterbegin', `<div class="banner">${ICON.info}<div>Bericht von ${esc(report.erstelltVon || 'jemand anderem')}. Du kannst ihn lesen, aber nicht ändern.</div></div>`);
    $$('#form > section', view).forEach((sec) => { if (!sec.querySelector('#thumbs')) sec.inert = true; });
    $$('#form .attach-actions', view).forEach((el) => { el.hidden = true; });
  }
  let unsaved = false;
  const pendingAdds = new Set(); // neu angehängte Dateien, die bei „Abbrechen“ wieder weg müssen
  const pendingRemovals = new Set(); // entfernte Dateien, die erst beim Speichern gelöscht werden
  const pendingTexte = new Map(); // geänderte Bildtexte, die erst beim Speichern übernommen werden
  let sitePlaene = []; // Pläne der gewählten Baustelle
  let speichertGerade = false;
  let rpNeuZeichnen = () => {}; // Rapportstunden neu zeichnen, wenn sich das Personal ändert

  const drawSum = () => {
    const groups = hoursByKategorie(report);
    $('#crew-sum').innerHTML = groups.length ? `
      ${groups.map((g) => `<div class="kv"><span>${esc(g.kategorie)} <small>(${g.personen})</small></span><b>${formatHours(g.stunden)}</b></div>`).join('')}
      <div class="kv total"><span>Gesamt</span><b>${formatHours(workedHours(report))}</b></div>${rpAufteilungHtml()}` : '';
  };
  // Aufteilung normale Stunden / Rapport, nur beim Tagesbericht mit Rapportstunden
  const rpAufteilungHtml = () => {
    const t = report.art === 'tagesbericht' ? stundenAufteilung(report) : null;
    return t ? `<div class="kv rp-teil"><span>davon normale Stunden</span><b>${formatHours(t.normal)}</b></div>
      <div class="kv rp-teil rapport"><span>davon Rapport (Regie)</span><b>${formatHours(t.rapport)}</b></div>` : '';
  };
  const changed = () => {
    unsaved = true;
    drawSum();
    $('#hours').textContent = report.mitarbeiter.length ? `Summe ${formatHours(workedHours(report))}` : '';
    $$('#crew .crew').forEach((el) => {
      el.querySelector('.crew-hours').textContent = formatHours(entryHours(report.mitarbeiter[Number(el.dataset.i)]));
    });
    $('#head-date').textContent = `${weekday(report.datum)}, ${formatDate(report.datum)}`;
  };

  const leave = (gespeichert = false) => {
    editorHooks = null;
    if (report.art === 'tagesbericht') {
      // gespeichert: zum Tagesbericht des Tages; abgebrochen: zurück, woher man kam
      if (gespeichert || !isDraft) location.hash = `#/tag/${report.datum}${report.fremd && report.erstelltVon ? `/${encodeURIComponent(report.erstelltVon)}` : ''}`;
      else location.hash = '#/stunden';
      return;
    }
    location.hash = report.art === 'aufmass' ? '#/aufmass/liste' : '#/';
  };
  const discard = async () => {
    for (const fid of pendingAdds) await db.deleteFile(fid);
    pendingAdds.clear();
    pendingTexte.clear();
    drafts.delete(report.id);
  };
  const save = async () => {
    if (!report.baustelleId && !report.baustelle) {
      toast('Bitte zuerst eine Baustelle auswählen.');
      chooseSite();
      return;
    }
    if (!report.art) report.art = 'tagesbericht';
    // leere Rapport-Zeilen nicht mitspeichern
    report.rapportPosten = rapportPostenOf({ ...report, art: 'tagesbericht', rapportAngefallen: true });
    if (report.art === 'aufmass') {
      report.positionen = (report.positionen || []).filter((p) => !positionLeer(p))
        .map((p) => { const q = normPosition(p); const z = q.zeilen.filter((x) => !zeileLeer(x) || x.info); return { ...q, zeilen: z.length ? z : [newZeile()] }; });
    }
    const fehlt = rapportFehlt(report) || (report.art === 'bedenken' ? bedenkenFehlt(report) : null);
    if (fehlt) {
      toast(fehlt.text, 4000);
      const el = fehlt.sel && $(fehlt.sel);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('missing');
        setTimeout(() => el.classList.remove('missing'), 2500);
      }
      return;
    }
    // Doppeltes Tippen und hängendes Speichern abfangen: nach 20 s gibt es eine Meldung,
    // der Bericht bleibt offen und kann noch einmal gespeichert werden.
    if (speichertGerade) return;
    speichertGerade = true;
    const knopf = $('#save-btn');
    const knopfText = knopf.textContent;
    knopf.disabled = true;
    knopf.textContent = 'Wird gespeichert …';
    try {
      await zeitlimit((async () => {
        // Upload-Status aus der Datenbank übernehmen, falls inzwischen hochgeladen wurde
        const fresh = await db.getReport(report.id);
        if (fresh) for (const k of ['syncedAt', 'syncError', 'remoteDir', 'remoteFiles']) report[k] = fresh[k];
        for (const k of ['personal', 'beginn', 'ende', 'pause']) delete report[k];
        for (const fid of pendingRemovals) { await db.deleteFile(fid); pendingRemovals.delete(fid); }
        for (const [fid, text] of pendingTexte) {
          const f = await db.getFile(fid);
          if (f) await db.putFile({ ...f, text });
          pendingTexte.delete(fid);
        }
        report.updatedAt = Date.now();
        report.dirty = true;
        await db.putReport(report);
        if (report.art === 'tagesbericht') await tagesStundenUebernehmen(report, stored);
      })(), 20000);
    } catch (err) {
      speichertGerade = false;
      knopf.disabled = false;
      knopf.textContent = knopfText;
      toast(`Speichern hat nicht geklappt (${err.message}). Bitte noch einmal auf „Speichern“ tippen.`, 6000);
      return;
    }
    speichertGerade = false;
    pendingAdds.clear();
    if (drafts.delete(report.id)) requestPersistentStorage();
    unsaved = false;
    toast(report.art === 'aufmass' ? 'Aufmaß gespeichert.' : report.art === 'bedenken' ? 'Bedenkenanmeldung gespeichert.' : report.art === 'tagesbericht' ? 'Tagesbericht gespeichert. Die Stunden sind eingetragen.' : 'Bericht gespeichert.');
    scheduleAutoSync(1500);
    leave(true);
  };
  const cancel = async () => {
    if (unsaved && !confirm(isDraft ? 'Neuen Bericht verwerfen?' : 'Änderungen verwerfen?')) return;
    await discard();
    leave();
  };
  $('#back').onclick = cancel;
  $('#cancel-btn').onclick = cancel;
  $('#save-btn').onclick = save;
  const delBtn = $('#delete-btn');
  if (delBtn) delBtn.onclick = () => removeReport(report, true);
  const pdfBtn = $('#pdf-btn');
  if (pdfBtn) pdfBtn.onclick = () => shareReport(report);

  gewerkeBinden(report, $('#gw'), () => changed());
  $$('[data-field]').forEach((el) => {
    el.addEventListener('input', () => {
      const key = el.dataset.field;
      report[key] = el.type === 'number' && key === 'pause' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
      if (el.tagName === 'TEXTAREA') autoGrow(el);
      changed();
    });
    if (el.tagName === 'TEXTAREA') autoGrow(el);
  });
  const drawSite = () => {
    $('#site-pick').innerHTML = report.baustelle
      ? `${ICON.pin}<span><b>${esc(report.baustelle)}</b>${report.adresse ? `<small>${esc(report.adresse)}</small>` : report.baustelleId ? '' : '<small>Nur in diesem Bericht</small>'}</span><em>Ändern</em>`
      : `${ICON.pin}<span><b class="muted">Baustelle auswählen</b><small>oder neue Baustelle erstellen</small></span>`;
  };
  const chooseSite = () => openSitePicker(report.baustelleId, async (site) => {
    report.baustelleId = site.id;
    report.baustelle = site.name;
    report.adresse = site.adresse || '';
    if (site.auftrag) {
      report.auftrag = site.auftrag;
      $('[data-field=auftrag]').value = site.auftrag;
    }
    if (site.id) {
      site.lastUsed = Date.now();
      await db.putSite(site);
    }
    drawSite();
    changed();
    planSiteLaden();
    if (!report.art) chooseArt();
  }, report.baustelleId ? '' : report.baustelle);
  $('#site-pick').onclick = chooseSite;
  drawSite();

  let wetterAutomatisch = () => {}; // wird weiter unten beim Wetter gesetzt
  const showRapport = () => {
    const bd = report.art === 'bedenken';
    $$('.rapport-only').forEach((el) => { el.hidden = report.art !== 'rapport'; });
    $$('.tagesbericht-only').forEach((el) => { el.hidden = report.art !== 'tagesbericht'; });
    $$('.sign-only').forEach((el) => { el.hidden = !['rapport', 'aufmass', 'bedenken'].includes(report.art); });
    $$('.bericht-only').forEach((el) => { el.hidden = report.art === 'aufmass' || bd; });
    $$('.bedenken-only').forEach((el) => { el.hidden = !bd; });
    $$('.ohne-bedenken').forEach((el) => { el.hidden = bd; });
    $('#sign-titel').textContent = signTitel(report);
    drawSign();
    if (bd) bedenkenVorbelegen();
  };
  const setArt = (art) => {
    const ersteWahl = !report.art;
    report.art = art;
    if (isDraft && ersteWahl) setTimeout(() => wetterAutomatisch(), 0);
    showRapport();
    $$('#art-seg button').forEach((b) => b.setAttribute('aria-checked', b.dataset.art === art));
    $('#head-title').textContent = `${isDraft ? (art === 'bedenken' ? 'Neue ' : 'Neuer ') : ''}${artLabel(report)}`;
    changed();
  };
  $$('#art-seg button').forEach((b) => { b.onclick = () => setArt(b.dataset.art); });
  const chooseArt = () => {
    const { sheet, close } = openSheet(`
      <h2>Was möchtest du erstellen?</h2>
      <div class="art-choice">${ARTEN.filter((a) => a.id !== 'tagesbericht').map((a) => `<button type="button" class="pick" data-art="${a.id}">
        ${a.id === 'rapport' ? ICON.clock : a.id === 'bedenken' ? ICON.info : ICON.doc}<span><b>${a.label}</b><small>${a.hint}</small></span></button>`).join('')}</div>
      <a class="banner tb-hinweis" href="#/stunden" style="margin-top:12px">${ICON.clock}<div>Tagesberichte schreibst du jetzt im Reiter „Stunden“. Daraus entstehen auch die Stunden.</div></a>`);
    $('.tb-hinweis', sheet).onclick = () => { close(); };
    $$('.pick', sheet).forEach((b) => { b.onclick = () => { close(); setArt(b.dataset.art); }; });
  };
  if (isDraft && !report.baustelleId) setTimeout(chooseSite, 150);
  $$('.aufmass-only').forEach((el) => { el.hidden = report.art !== 'aufmass'; });

  // Aufmaß wie auf Papier: Position mit Messzeilen (Stück × Länge × Breite × Höhe), Abzüge, Netto
  let aufmassNeu = () => {};
  if (report.art === 'aufmass') {
    report.positionen = (report.positionen || []).map(normPosition);
    const eh = (p) => einheitLabel(p.einheit);
    const drawSummen = () => {
      const s = aufmassSummen(report);
      $('#am-summen').innerHTML = s.map((x) => `<div class="kv total"><span>Gesamt ${x.label}</span><b>${formatMenge(x.menge)} ${x.label}</b></div>`).join('');
      $('#am-sum-kurz').textContent = s.map((x) => `${formatMenge(x.menge)} ${x.label}`).join(' · ');
    };
    const hatMasse = (z) => [z.laenge, z.breite, z.hoehe].some((v) => String(v ?? '').trim() !== '');
    const zeileHtml = (p, z, j) => {
      if (z.info) return `<div class="am-zeile am-info" data-j="${j}"><div class="am-ztext">${esc(z.text)}</div></div>`;
      const m = zeileMenge(z, p.einheit);
      return `
        <div class="am-zeile${z.abzug ? ' abzug' : ''}" data-j="${j}">${z.text ? `
          <div class="am-ztext">${esc(z.text)}</div>` : ''}
          <input type="text" inputmode="decimal" data-z="stueck" value="${esc(z.stueck)}" placeholder="1" aria-label="Stück">
          <input type="text" inputmode="decimal" data-z="laenge" value="${esc(z.laenge)}" aria-label="Länge">
          <input type="text" inputmode="decimal" data-z="breite" value="${esc(z.breite)}" aria-label="Breite">
          <input type="text" inputmode="decimal" data-z="hoehe" value="${esc(z.hoehe)}" aria-label="Höhe">
          <div class="am-zfuss">
            <button type="button" class="chip am-abzug" aria-pressed="${!!z.abzug}">− Abzug</button>
            <span class="am-gleich">=</span>
            <input type="text" inputmode="decimal" class="am-wert" data-z="wert" value="${hatMasse(z) ? (m ? formatMenge(m) : '') : esc(z.wert)}" ${hatMasse(z) ? 'readonly tabindex="-1"' : 'placeholder="Meßgehalt"'} aria-label="Meßgehalt">
            <span class="am-eh">${eh(p)}</span>
            <button type="button" class="icon-btn am-zdel" aria-label="Zeile entfernen">${ICON.x}</button>
          </div>
        </div>`;
    };
    const nettoHtml = (p) => {
      const s = positionSumme(p);
      return s.abzug
        ? `<span>${formatMenge(s.mess)} − ${formatMenge(s.abzug)} =</span> <b>${formatMenge(s.netto)} ${eh(p)}</b>`
        : `<span>Netto</span> <b>${formatMenge(s.netto)} ${eh(p)}</b>`;
    };
    const drawPositionen = () => {
      $('#positionen').innerHTML = report.positionen.map((p, i) => `
        <div class="am-pos" data-i="${i}">
          <div class="am-row1">
            <label class="field am-nr"><span>Lfd. Nr.</span><input type="text" data-k="pos" value="${esc(p.pos)}"></label>
            <label class="field am-bez"><span>Bezeichnung</span><input type="text" data-k="bezeichnung" value="${esc(p.bezeichnung)}" placeholder="z. B. Wand Nord, Fensterbank"></label>
            <button type="button" class="icon-btn am-del" aria-label="Position entfernen">${ICON.trash}</button>
          </div>
          <div class="seg am-einheit" role="radiogroup" aria-label="Einheit">${EINHEITEN.map((x) => `<button type="button" role="radio" data-e="${x.id}" aria-checked="${p.einheit === x.id}">${x.label}</button>`).join('')}</div>
          <div class="am-kopf"><span>Stück</span><span>Länge</span><span>Breite</span><span>Höhe</span></div>
          <div class="am-zeilen">${p.zeilen.map((z, j) => zeileHtml(p, z, j)).join('')}</div>
          <div class="am-pfuss">
            <button type="button" class="btn soft am-addz">${ICON.plus} Zeile</button>
            <div class="am-netto">${nettoHtml(p)}</div>
          </div>
        </div>`).join('');
      $$('#positionen .am-pos').forEach((el) => {
        const p = report.positionen[Number(el.dataset.i)];
        const neuRechnen = () => { $('.am-netto', el).innerHTML = nettoHtml(p); drawSummen(); changed(); };
        $$('.am-row1 input', el).forEach((inp) => { inp.oninput = () => { p[inp.dataset.k] = inp.value; changed(); }; });
        $$('.am-einheit button', el).forEach((b) => {
          b.onclick = () => { p.einheit = b.dataset.e; drawPositionen(); drawSummen(); changed(); };
        });
        $$('.am-zeile:not(.am-info)', el).forEach((zel) => {
          const z = p.zeilen[Number(zel.dataset.j)];
          const wert = $('.am-wert', zel);
          $$('input', zel).forEach((inp) => {
            inp.oninput = () => {
              if (inp === wert && wert.readOnly) return;
              z[inp.dataset.z] = inp.value;
              if (inp !== wert) {
                const mit = hatMasse(z);
                wert.readOnly = mit;
                wert.tabIndex = mit ? -1 : 0;
                wert.placeholder = mit ? '' : 'Meßgehalt';
                if (mit) { const m = zeileMenge(z, p.einheit); wert.value = m ? formatMenge(m) : ''; } else wert.value = z.wert || '';
              }
              neuRechnen();
            };
          });
          $('.am-abzug', zel).onclick = (ev) => {
            z.abzug = !z.abzug;
            ev.currentTarget.setAttribute('aria-pressed', z.abzug);
            zel.classList.toggle('abzug', z.abzug);
            neuRechnen();
          };
          $('.am-zdel', zel).onclick = () => {
            if (p.zeilen.length === 1) { p.zeilen[0] = newZeile(); } else p.zeilen.splice(Number(zel.dataset.j), 1);
            drawPositionen(); drawSummen(); changed();
          };
        });
        $('.am-addz', el).onclick = () => {
          p.zeilen.push(newZeile());
          drawPositionen(); changed();
          const z = $$('.am-zeile', $$('#positionen .am-pos')[Number(el.dataset.i)]).pop();
          $('input', z)?.focus();
        };
        $('.am-del', el).onclick = () => {
          if (!positionLeer(p) && !confirm('Position entfernen?')) return;
          report.positionen.splice(Number(el.dataset.i), 1);
          if (!report.positionen.length) report.positionen.push(newPosition(1));
          drawPositionen(); drawSummen(); changed();
        };
      });
    };
    $('#add-pos').onclick = () => {
      const letzte = report.positionen[report.positionen.length - 1];
      const nr = report.positionen.length ? (parseInt(letzte.pos, 10) || report.positionen.length) + 1 : 1;
      report.positionen.push(newPosition(nr, letzte?.einheit || 'm2'));
      drawPositionen(); drawSummen(); changed();
      const neu = $$('#positionen .am-pos').pop();
      neu?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('[data-k=bezeichnung]', neu)?.focus();
    };
    if (!report.positionen.length) report.positionen.push(newPosition(1));
    drawPositionen();
    drawSummen();
    aufmassNeu = () => { drawPositionen(); drawSummen(); };
  }

  // Rapport: Abrechnung, Maschinenstunden, Unterschrift
  $$('#abr-seg button').forEach((b) => {
    b.onclick = () => {
      report.abrechnung = b.dataset.abr;
      $$('#abr-seg button').forEach((x) => x.setAttribute('aria-checked', x === b));
      changed();
    };
  });
  const drawMaschinenSum = () => {
    const h = maschinenStunden(report);
    $('#masch-sum').textContent = h ? `Summe ${formatHours(h)}` : '';
  };
  const drawMaschinen = () => {
    const list = report.maschinen;
    $('#maschinen').innerHTML = list.map((m, i) => `
      <div class="masch" data-i="${i}">
        <label class="field"><span>Maschine / Fahrzeug</span><input type="text" data-m="bezeichnung" value="${esc(m.bezeichnung)}" placeholder="z. B. Bagger"></label>
        <label class="field"><span>Stunden</span><input type="text" inputmode="decimal" data-m="stunden" value="${esc(m.stunden)}" placeholder="0"></label>
        <button type="button" class="icon-btn masch-remove" aria-label="Maschine entfernen">${ICON.x}</button>
      </div>`).join('');
    $$('#maschinen .masch').forEach((el) => {
      const m = list[Number(el.dataset.i)];
      $$('[data-m]', el).forEach((inp) => {
        inp.oninput = () => { m[inp.dataset.m] = inp.value; drawMaschinenSum(); changed(); };
      });
      $('.masch-remove', el).onclick = () => { list.splice(Number(el.dataset.i), 1); drawMaschinen(); changed(); };
    });
    drawMaschinenSum();
  };
  $$('#masch-quick [data-masch]').forEach((b) => {
    b.onclick = () => {
      report.maschinen.push({ bezeichnung: b.dataset.masch, stunden: '' });
      drawMaschinen();
      changed();
      const inputs = $$('#maschinen .masch');
      $(`[data-m=${b.dataset.masch ? 'stunden' : 'bezeichnung'}]`, inputs[inputs.length - 1]).focus();
    };
  });
  drawMaschinen();

  // Rapportstunden im Tagesbericht: Frage Ja/Nein, dann je Zeile Person, Stunden und Arbeit
  const drawRpSum = () => {
    const h = rapportStunden(report);
    $('#rp-sum').textContent = report.rapportAngefallen && h ? `Summe ${formatHours(h)}` : '';
    const warn = $('#rp-warn');
    if (warn) {
      const zuViel = rapportZuViel(report);
      warn.innerHTML = zuViel.length ? `<span>Mehr Rapportstunden als Arbeitszeit:</span> <span data-roh>${esc(zuViel.join(', '))}</span>` : '';
    }
    drawSum();
  };
  const drawRapportPosten = () => {
    $$('#rp-seg button').forEach((b) => b.setAttribute('aria-checked', report.rapportAngefallen === (b.dataset.rp === 'ja')));
    if (!report.rapportAngefallen) { $('#rp-box').innerHTML = ''; drawRpSum(); return; }
    const list = report.rapportPosten;
    const crew = report.mitarbeiter;
    const frei = crew.filter((e) => !list.some((p) => (p.personId || p.name) === (e.personId || e.name)));
    $('#rp-box').innerHTML = list.map((p, i) => `
      <div class="rp-posten" data-i="${i}">
        <div class="crew-head">
          <div class="avatar rp">${esc((p.name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div>
          <span><b>${esc(p.name || 'Ohne Namen')}</b><small>${esc(p.kategorie || '')}</small></span>
          <label class="field rp-std"><input type="text" inputmode="decimal" data-p="stunden" value="${esc(p.stunden)}" placeholder="0"><small>Std.</small></label>
          <button type="button" class="icon-btn rp-remove" aria-label="Zeile entfernen">${ICON.x}</button>
        </div>
        <label class="field"><span>Arbeit als Rapport</span><input type="text" data-p="arbeit" value="${esc(p.arbeit)}" placeholder="z. B. Zusatzarbeit Kellerwand ausbessern"></label>
      </div>`).join('')
      + '<div class="hint rp-warn" id="rp-warn"></div>'
      + (crew.length
        ? `<div class="chips" id="rp-quick">${frei.map((e) => `<button type="button" class="chip" data-rp-person="${esc(e.personId || e.name)}">${ICON.plus} ${esc(e.name)}</button>`).join('')}
            ${frei.length > 1 ? `<button type="button" class="chip" data-rp-person="*">${ICON.plus} Alle</button>` : ''}</div>`
        : '<p class="hint" style="margin:0">Zuerst oben das Personal auswählen, dann hier die Rapportstunden je Person eintragen.</p>');
    $$('#rp-box .rp-posten').forEach((el) => {
      const p = list[Number(el.dataset.i)];
      $$('[data-p]', el).forEach((inp) => { inp.oninput = () => { p[inp.dataset.p] = inp.value; drawRpSum(); changed(); }; });
      $('.rp-remove', el).onclick = () => { list.splice(Number(el.dataset.i), 1); drawRapportPosten(); changed(); };
    });
    $$('#rp-quick [data-rp-person]').forEach((b) => {
      b.onclick = () => {
        const wahl = b.dataset.rpPerson === '*' ? frei : frei.filter((e) => (e.personId || e.name) === b.dataset.rpPerson);
        // gleiche Arbeit wie die letzte Zeile vorschlagen, Stunden trägt man selbst ein
        const arbeit = list.length ? list[list.length - 1].arbeit : '';
        for (const e of wahl) list.push({ personId: e.personId || null, name: e.name, kategorie: kategorieOf(e), stunden: '', arbeit });
        drawRapportPosten();
        changed();
        const zeilen = $$('#rp-box .rp-posten');
        $('[data-p=stunden]', zeilen[zeilen.length - wahl.length])?.focus();
      };
    });
    drawRpSum();
  };
  rpNeuZeichnen = drawRapportPosten;
  $$('#rp-seg button').forEach((b) => {
    b.onclick = () => {
      report.rapportAngefallen = b.dataset.rp === 'ja';
      drawRapportPosten();
      changed();
    };
  });
  drawRapportPosten();

  const drawSign = () => {
    const u = report.unterschrift;
    $('#sign-box').innerHTML = u?.dataUrl
      ? `<div class="sign-done"><img src="${u.dataUrl}" alt="Unterschrift">
          <small>${esc(u.name || 'Ohne Namen')} · ${new Date(u.zeit).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}</small></div>
         <div class="row two"><button type="button" class="btn soft" id="sign-btn">Neu signieren</button>
         <button type="button" class="btn ghost" id="sign-del">Entfernen</button></div>`
      : `<p class="hint" style="margin:0 0 12px">${report.art === 'aufmass' ? 'Der Auftraggeber erkennt das Aufmaß mit dem Finger an.' : report.art === 'bedenken' ? 'Wird das Schreiben vor Ort übergeben, bestätigt der Auftraggeber oder die Bauleitung hier den Empfang. Damit ist belegt, dass die Bedenken angekommen sind.' : 'Der Bauherr bestätigt den Rapport mit dem Finger.'}</p>
         <button type="button" class="btn soft block" id="sign-btn">${report.art === 'bedenken' ? 'Empfang bestätigen lassen' : 'Unterschreiben lassen'}</button>`;
    $('#sign-btn').onclick = () => openSignature(u?.name || '', (res) => { report.unterschrift = res; drawSign(); changed(); }, signTitel(report));
    const del = $('#sign-del');
    if (del) del.onclick = () => { if (confirm('Unterschrift entfernen?')) { report.unterschrift = null; drawSign(); changed(); } };
  };
  const bedenkenVorbelegen = bedenkenBinden(report, { changed });
  showRapport();

  // Tagesbericht: Mitarbeiter sehen nur das angemeldete Konto und können kein Personal hinzufügen.
  // Weiteres Personal hinzufügen oder entfernen darf nur der Admin (seit 1.88.2, auch bei älteren Berichten).
  const nurIch = istTb(report) && !isAdmin();
  const drawCrew = () => {
    const crew = report.mitarbeiter;
    $('#crew').innerHTML = crew.map((e, i) => `
      <div class="crew" data-i="${i}">
        <div class="crew-head">
          <div class="avatar">${esc((e.name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div>
          <span><b>${esc(e.name)}</b><small>${esc(kategorieOf(e))}</small></span>
          <b class="crew-hours">${formatHours(entryHours(e))}</b>
          ${nurIch ? '' : `<button type="button" class="icon-btn crew-remove" aria-label="${esc(e.name)} entfernen">${ICON.x}</button>`}
        </div>
        <div class="row three">
          <div class="field"><span>Beginn</span>${zeitWahlHtml('', e.beginn, 'beginn')}</div>
          <div class="field"><span>Ende</span>${zeitWahlHtml('', e.ende, 'ende')}</div>
          <label class="field"><span>Pause</span><input type="number" inputmode="numeric" min="0" step="5" data-k="pause" value="${esc(e.pause)}" placeholder="Min."></label>
        </div>
      </div>`).join('') + (crew.length > 1
      ? '<button type="button" class="link-btn" id="crew-same">Zeiten der ersten Person für alle übernehmen</button>' : '')
      + (nurIch && !report.fremd && crew.length <= 1 ? `<p class="hint" style="margin:6px 2px 12px">${crew.length ? 'Hier steht nur dein eigener Name. Jeder schreibt seinen eigenen Tagesbericht.' : 'Bitte zuerst unter Einstellungen deinen Namen eintragen.'}</p>`
        : crew.length || nurIch ? '' : '<p class="hint" style="margin:0 0 12px">Noch kein Personal ausgewählt.</p>');
    $$('#crew .crew').forEach((el) => {
      const e = crew[Number(el.dataset.i)];
      $$('.zeitwahl', el).forEach((box) => zeitWahlBinden(box, (v) => { e[box.dataset.k] = v; changed(); }));
      $('[data-k="pause"]', el).oninput = (ev) => {
        e.pause = ev.target.value === '' ? '' : Number(ev.target.value);
        changed();
      };
      const weg = $('.crew-remove', el);
      if (weg) weg.onclick = () => {
        crew.splice(Number(el.dataset.i), 1);
        drawCrew();
        changed();
      };
    });
    drawSum();
    rpNeuZeichnen();
    const same = $('#crew-same');
    if (same) same.onclick = () => {
      const [first] = crew;
      for (const e of crew) Object.assign(e, { beginn: first.beginn, ende: first.ende, pause: first.pause });
      drawCrew();
      changed();
    };
  };
  $('#add-crew').hidden = nurIch;
  $('#add-crew').onclick = () => openPeoplePicker(report.mitarbeiter.map((e) => e.personId), (people) => {
    // Neue Personen übernehmen die Zeiten der ersten Person im Bericht, sonst 7:00 bis 16:00
    const first = report.mitarbeiter[0];
    for (const p of people) {
      report.mitarbeiter.push({
        personId: p.id, name: p.name, kategorie: kategorieOf(p),
        beginn: first ? first.beginn : '07:00', ende: first ? first.ende : '16:00', pause: first ? first.pause : 30,
      });
    }
    sortCrew(report.mitarbeiter);
    drawCrew();
    changed();
  });
  drawCrew();
  drawSum();
  $('#hours').textContent = report.mitarbeiter.length ? `Summe ${formatHours(workedHours(report))}` : '';

  $$('#wetter .chip').forEach((chip) => {
    chip.onclick = () => {
      const w = chip.dataset.wetter;
      report.wetter = report.wetter.includes(w) ? report.wetter.filter((x) => x !== w) : [...report.wetter, w];
      chip.setAttribute('aria-pressed', report.wetter.includes(w));
      wetterVonHand();
      changed();
    };
  });

  // Wetter über den Standort des Handys holen (Knopf, bei neuen Berichten auch automatisch)
  function wetterVonHand() {
    if (!report.wetterAuto) return;
    report.wetterAuto = null;
    wetterInfoZeigen();
  }
  $('[data-field=temperatur]').addEventListener('input', () => wetterVonHand());
  const wetterLeer = () => !report.wetter.length && String(report.temperatur ?? '').trim() === '';
  function wetterInfoZeigen() {
    const a = report.wetterAuto;
    $('#wetter-info').innerHTML = a ? `<span>Wetter automatisch eingetragen. Du kannst es ändern.</span>
      ${a.station ? `<br><span>Wetterstation:</span> <span data-roh>${esc(a.station)}</span>` : ''}
      <br><span>Quelle: Deutscher Wetterdienst</span>` : '';
  }
  const WETTER_FEHLER = {
    offline: 'Kein Netz. Wetter bitte von Hand eintragen oder später noch einmal holen.',
    verboten: 'Standort nicht erlaubt. Wetter bitte von Hand eintragen.',
    'kein-standort': 'Standort nicht gefunden. Wetter bitte von Hand eintragen oder später noch einmal holen.',
    'kein-geraet': 'Dieses Gerät kann keinen Standort bestimmen. Wetter bitte von Hand eintragen.',
    dienst: 'Wetterdienst nicht erreichbar. Wetter bitte von Hand eintragen oder später noch einmal holen.',
    zukunft: 'Für Tage in der Zukunft gibt es noch kein Wetter.',
  };
  let wetterLaeuft = false;
  const wetterAbfragen = async (automatisch) => {
    if (wetterLaeuft) return;
    if (!automatisch && !wetterLeer() && !confirm('Neues Wetter übernehmen? Deine Angaben werden ersetzt.')) return;
    wetterLaeuft = true;
    const knopf = $('#wetter-holen');
    knopf.disabled = true;
    $('#wetter-info').innerHTML = '<span>Wetter wird geholt …</span>';
    const vorher = JSON.stringify([report.wetter, report.temperatur]);
    try {
      const w = await wetterHolen(report.datum);
      if (!document.body.contains(knopf)) return; // Bericht inzwischen verlassen
      // automatisch: nichts überschreiben, was in der Zwischenzeit von Hand eingetragen wurde
      if (automatisch && JSON.stringify([report.wetter, report.temperatur]) !== vorher) { wetterInfoZeigen(); return; }
      report.wetter = w.wetter;
      report.temperatur = w.temperatur;
      report.wetterAuto = { zeit: new Date().toISOString(), datum: report.datum, station: w.station, quelle: 'DWD (Bright Sky)' };
      $$('#wetter .chip').forEach((c) => c.setAttribute('aria-pressed', report.wetter.includes(c.dataset.wetter)));
      $('[data-field=temperatur]').value = report.temperatur;
      wetterInfoZeigen();
      changed();
    } catch (err) {
      if (!document.body.contains(knopf)) return;
      const text = WETTER_FEHLER[err.art] || WETTER_FEHLER.dienst;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      $('#wetter-info').innerHTML = `<span class="wetter-fehler">${esc(text)}</span>${err.art === 'verboten' && ios
        ? '<br><span>iPhone: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites › „Beim Verwenden der App“.</span>' : ''}`;
    } finally {
      wetterLaeuft = false;
      knopf.disabled = false;
    }
  };
  $('#wetter-holen').onclick = () => wetterAbfragen(false);
  wetterInfoZeigen();
  wetterAutomatisch = () => {
    if (settings.wetterAuto !== false && report.art !== 'aufmass' && report.art !== 'bedenken' && wetterLeer()) wetterAbfragen(true);
  };
  if (isDraft && report.art === 'tagesbericht') setTimeout(() => wetterAutomatisch(), 0);

  const drawThumbs = async () => {
    const files = (await db.filesFor(report.id)).filter((f) => !pendingRemovals.has(f.id) && !f.fotoAufmass && !f.planMarkierung && !f.raumAufmass);
    $('#file-sum').textContent = files.length ? `${files.length} · ${formatBytes(files.reduce((s, f) => s + f.size, 0))}` : '';
    const bildtext = (f) => (pendingTexte.has(f.id) ? pendingTexte.get(f.id) : f.text || '');
    $('#thumbs').innerHTML = files.map((f) => {
      const bild = f.type.startsWith('image/');
      const inner = !f.blob?.size
        ? `<div class="doc defekt">${ICON.doc}<span>Leer, bitte löschen und neu aufnehmen</span></div>`
        : bild
        ? `<img src="${objectUrl(f.blob)}" alt="${esc(f.name)}" loading="lazy">`
        : `<div class="doc">${ICON.doc}<span>${esc(f.name)}</span></div>`;
      return `<div class="thumb-item" data-id="${f.id}"><div class="thumb">
        <button type="button" class="open" aria-label="${esc(f.name)} öffnen">${inner}</button>
        <span class="size">${formatBytes(f.size)}</span>
        ${bild ? `<button type="button" class="markieren" aria-label="Foto markieren">${ICON.pencil}</button>` : ''}
        ${bild && f.fotoNr ? `<span class="foto-nr">Foto ${f.fotoNr}</span>` : ''}
        ${bild && sitePlaene.length ? `<button type="button" class="auf-plan" aria-label="Auf dem Plan zeigen">${ICON.pin}</button>` : ''}
        <button type="button" class="remove" aria-label="${esc(f.name)} entfernen">${ICON.x}</button></div>
        ${bild ? `<button type="button" class="bildtext${bildtext(f) ? ' voll' : ''}">${bildtext(f) ? esc(bildtext(f)) : '+ Text zum Bild'}</button>` : ''}</div>`;
    }).join('');
    $$('#thumbs .thumb-item').forEach((t) => {
      const file = files.find((f) => f.id === t.dataset.id);
      $('.open', t).onclick = () => openFile(file, files);
      const mk = $('.markieren', t);
      if (mk) mk.onclick = async () => {
        let blob;
        try {
          blob = await openMarkup(file.blob);
        } catch {
          toast('Dieses Foto kann nicht bearbeitet werden.');
          return;
        }
        if (!blob) return;
        const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
        try {
          if (pendingAdds.has(file.id)) {
            await zeitlimit(db.putFile({ ...file, name, type: 'image/jpeg', blob, size: blob.size }), 20000);
          } else {
            // Original bleibt bis zum Speichern erhalten, damit „Abbrechen“ es zurückholt.
            const fid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
            const { remoteName, uploadedPath, ...rest } = file;
            await zeitlimit(db.putFile({ ...rest, id: fid, name, type: 'image/jpeg', blob, size: blob.size, text: bildtext(file) }), 20000);
            if (pendingTexte.has(file.id)) { pendingTexte.set(fid, pendingTexte.get(file.id)); pendingTexte.delete(file.id); }
            pendingAdds.add(fid);
            pendingRemovals.add(file.id);
          }
        } catch (err) {
          toast(`Das markierte Foto konnte nicht gespeichert werden (${err.message}). Bitte noch einmal versuchen.`, 6000);
          return;
        }
        changed();
        drawThumbs();
      };
      const ap = $('.auf-plan', t);
      if (ap) ap.onclick = () => fotoAufPlan(file);
      const bt = $('.bildtext', t);
      if (bt) bt.onclick = () => {
        const { sheet, close } = openSheet(`<h2>Text zum Bild</h2>
          <label class="field"><span>Beschreibung</span><textarea id="bt-text" rows="3" placeholder="z. B. Riss an der Fassade, Nordseite"></textarea></label>
          <div class="row sheet-actions"><button type="button" class="btn ghost" id="bt-cancel">Abbrechen</button><button type="button" class="btn primary" id="bt-ok">Übernehmen</button></div>`);
        const ta = $('#bt-text', sheet);
        ta.value = bildtext(file);
        setTimeout(() => ta.focus(), 250);
        $('#bt-cancel', sheet).onclick = close;
        $('#bt-ok', sheet).onclick = () => {
          const text = ta.value.trim();
          if (text !== (file.text || '')) pendingTexte.set(file.id, text); else pendingTexte.delete(file.id);
          close();
          changed();
          drawThumbs();
        };
      };
      $('.remove', t).onclick = async () => {
        if (!confirm(`„${file.name}“ aus dem Bericht entfernen?`)) return;
        if (pendingAdds.delete(file.id)) await db.deleteFile(file.id);
        else pendingRemovals.add(file.id);
        changed();
        drawThumbs();
      };
    });
  };

  const addFiles = async (list) => {
    const ids = [];
    if (!list.length) return ids;
    $('#sync-state').textContent = 'Anhänge werden vorbereitet …';
    for (const file of list) {
      if (file.size > MAX_FILE_BYTES) {
        toast(`„${file.name}“ ist größer als 25 MB und wurde nicht hinzugefügt.`, 4000);
        continue;
      }
      let prepared;
      try {
        prepared = await prepareFile(file);
      } catch (err) {
        toast(`„${file.name}“ konnte nicht gelesen werden (${err.message}). Bitte noch einmal versuchen.`, 5000);
        continue;
      }
      const fid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      pendingAdds.add(fid);
      ids.push(fid);
      await db.putFile({
        id: fid,
        reportId: report.id,
        name: prepared.name,
        type: prepared.type,
        size: prepared.blob.size,
        blob: prepared.blob,
        addedAt: Date.now(),
      });
    }
    changed();
    updateState();
    drawThumbs();
    return ids;
  };
  $('#cam').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#pick').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };

  // Foto-Aufmaß: Original-Foto und Foto mit Maßen hängen als Dateien am Aufmaß, die Messung
  // selbst steht in report.fotoAufmasse. Übernommene Positionen tragen fotoAufmass = id.
  const faNeueDatei = async (blob, name, fa, extra = {}) => {
    const fid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    pendingAdds.add(fid);
    await db.putFile({ id: fid, reportId: report.id, name, type: 'image/jpeg', size: blob.size, blob, addedAt: Date.now(), fotoAufmass: fa, ...extra });
  };
  const faDateien = async (id) => (await db.filesFor(report.id)).filter((f) => f.fotoAufmass?.id === id && !pendingRemovals.has(f.id));
  const faDateiWeg = async (f) => {
    if (pendingAdds.delete(f.id)) await db.deleteFile(f.id);
    else pendingRemovals.add(f.id);
  };
  const faPositionen = (daten) => {
    const neu = alsPositionen(daten).map(normPosition);
    const alte = report.positionen.filter((p) => p.fotoAufmass === daten.id);
    const nummern = alte.map((p) => p.pos);
    let max = Math.max(0, ...report.positionen.filter((p) => p.fotoAufmass !== daten.id && !positionLeer(p)).map((p) => parseInt(p.pos, 10) || 0));
    for (const p of neu) p.pos = nummern.length ? nummern.shift() : String(++max);
    const liste = [];
    let eingefuegt = false;
    for (const p of report.positionen) {
      if (p.fotoAufmass === daten.id) {
        if (!eingefuegt) { liste.push(...neu); eingefuegt = true; }
      } else if (!positionLeer(p)) liste.push(p);
    }
    if (!eingefuegt) liste.push(...neu);
    report.positionen = liste.length ? liste : [newPosition(1)];
  };
  const faOeffnen = async (blob, daten, neu) => {
    let erg;
    try {
      erg = await openFotoAufmass(blob, daten);
    } catch {
      toast('Dieses Foto kann nicht geöffnet werden.');
      return;
    }
    if (!erg) return;
    const d = erg.daten;
    const nr = d.titel.replace(/\D+/g, '') || '1';
    if (neu) await faNeueDatei(blob, `foto-aufmass-${nr}-original.jpg`, { id: d.id, rolle: 'original' });
    for (const f of await faDateien(d.id)) if (f.fotoAufmass.rolle === 'plan') await faDateiWeg(f);
    await faNeueDatei(erg.plan, `foto-aufmass-${nr}.jpg`, { id: d.id, rolle: 'plan' }, { text: `${d.titel} (Maße aus Foto ermittelt, nur ungefähr)` });
    const i = report.fotoAufmasse.findIndex((x) => x.id === d.id);
    if (i >= 0) report.fotoAufmasse[i] = d; else report.fotoAufmasse.push(d);
    faPositionen(d);
    aufmassNeu();
    changed();
    drawFa();
    toast('Foto-Aufmaß als Positionen übernommen.');
  };
  const drawFa = async () => {
    const box = $('#fa-karten');
    if (!box) return;
    const files = await db.filesFor(report.id);
    box.innerHTML = report.fotoAufmasse.map((d) => {
      const plan = files.find((f) => f.fotoAufmass?.id === d.id && f.fotoAufmass.rolle === 'plan' && !pendingRemovals.has(f.id));
      return `<div class="fa-karte" data-id="${d.id}">
        <button type="button" class="fa-karte-bild" aria-label="Foto ansehen">${plan ? `<img src="${objectUrl(plan.blob)}" alt="">` : ICON.camera}</button>
        <div class="fa-karte-text"><b>${esc(d.titel)}</b><small>${esc(kurzfassung(d))}</small></div>
        <button type="button" class="btn soft fa-bearbeiten">${ICON.pencil}</button>
        <button type="button" class="icon-btn fa-weg" aria-label="Foto-Aufmaß entfernen">${ICON.trash}</button>
      </div>`;
    }).join('');
    $$('.fa-karte', box).forEach((el) => {
      const d = report.fotoAufmasse.find((x) => x.id === el.dataset.id);
      const plan = files.find((f) => f.fotoAufmass?.id === d.id && f.fotoAufmass.rolle === 'plan' && !pendingRemovals.has(f.id));
      $('.fa-karte-bild', el).onclick = () => { if (plan) openFile(plan); };
      $('.fa-bearbeiten', el).onclick = async () => {
        const orig = (await faDateien(d.id)).find((f) => f.fotoAufmass.rolle === 'original');
        if (!orig) { toast('Das Original-Foto fehlt auf diesem Handy.'); return; }
        faOeffnen(orig.blob, d, false);
      };
      $('.fa-weg', el).onclick = async () => {
        if (!confirm(`„${d.titel}“ und die daraus übernommenen Positionen entfernen?`)) return;
        for (const f of await faDateien(d.id)) await faDateiWeg(f);
        report.fotoAufmasse = report.fotoAufmasse.filter((x) => x !== d);
        report.positionen = report.positionen.filter((p) => p.fotoAufmass !== d.id);
        if (!report.positionen.length) report.positionen.push(newPosition(1));
        aufmassNeu();
        changed();
        drawFa();
      };
    });
  };
  if (report.art === 'aufmass') {
    report.fotoAufmasse = report.fotoAufmasse || [];
    $('#fa-foto').onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      let prepared;
      try {
        prepared = await prepareFile(file);
      } catch (err) {
        toast(`Das Foto konnte nicht gelesen werden (${err.message}).`, 4000);
        return;
      }
      const nr = Math.max(0, ...report.fotoAufmasse.map((x) => parseInt(x.titel.replace(/\D+/g, ''), 10) || 0)) + 1;
      faOeffnen(prepared.blob, neuesFotoAufmass(nr), true);
    };
    drawFa();
  }

  // Raumaufmaß: ist vorübergehend eine eigene App (raumaufmass/). Räume aus älteren Aufmaßen
  // (report.raeume, Grundriss als SVG-Datei, Positionen mit raum = id) bleiben hier sichtbar und
  // lassen sich entfernen, aber nicht mehr bearbeiten.
  const raDateien = async (id) => (await db.filesFor(report.id)).filter((f) => f.raumAufmass?.id === id && !pendingRemovals.has(f.id));
  const drawRa = async () => {
    const box = $('#ra-karten');
    if (!box) return;
    const files = await db.filesFor(report.id);
    const planVon = (id) => files.find((f) => f.raumAufmass?.id === id && !pendingRemovals.has(f.id));
    const gesamtDateien = files.filter((f) => f.raumAufmass?.rolle === 'gesamt' && !pendingRemovals.has(f.id));
    box.innerHTML = [
      ...gesamtDateien.map((f) => `<div class="fa-karte ra-gesamt" data-file="${f.id}">
        <button type="button" class="fa-karte-bild ra-karte-bild" aria-label="Grundriss ansehen"><img src="${objectUrl(f.blob)}" alt=""></button>
        <div class="fa-karte-text"><b>Grundriss gesamt</b><small>${esc(f.text || '')}</small></div>
      </div>`),
      ...report.raeume.map((r) => {
        const plan = planVon(r.id);
        return `<div class="fa-karte" data-id="${r.id}">
        <button type="button" class="fa-karte-bild ra-karte-bild" aria-label="Grundriss ansehen">${plan ? `<img src="${objectUrl(plan.blob)}" alt="">` : ICON.plan}</button>
        <div class="fa-karte-text"><b>${esc(r.name)}</b><small>${esc(raumKurz(r))}</small></div>
        <button type="button" class="icon-btn fa-weg ra-weg" aria-label="Raum entfernen">${ICON.trash}</button>
      </div>`;
      }),
    ].join('');
    $$('.ra-gesamt', box).forEach((el) => {
      const f = gesamtDateien.find((x) => x.id === el.dataset.file);
      $('.ra-karte-bild', el).onclick = () => openFile(f);
    });
    $$('.fa-karte[data-id]', box).forEach((el) => {
      const r = report.raeume.find((x) => x.id === el.dataset.id);
      const plan = planVon(r.id);
      $('.ra-karte-bild', el).onclick = () => { if (plan) openFile(plan); };
      $('.ra-weg', el).onclick = async () => {
        if (!confirm(`„${r.name}“ und die daraus übernommenen Positionen entfernen?`)) return;
        for (const f of await raDateien(r.id)) await faDateiWeg(f);
        if (r.gruppe) for (const f of await raDateien(r.gruppe)) await faDateiWeg(f);
        report.raeume = report.raeume.filter((x) => x !== r);
        report.positionen = report.positionen.filter((p) => p.raum !== r.id);
        if (!report.positionen.length) report.positionen.push(newPosition(1));
        aufmassNeu();
        changed();
        drawRa();
      };
    });
  };
  if (report.art === 'aufmass') {
    report.raeume = report.raeume || [];
    drawRa();
  }

  function updateState() {
    const el = $('#sync-state');
    if (!el) return;
    if (isDraft) el.innerHTML = '';
    else if (!isConfigured(settings)) el.innerHTML = '<span class="pill local">Nur auf dem Handy</span>';
    else if (syncing) el.innerHTML = '<span class="pill pending">Wird hochgeladen …</span>';
    else if (report.syncError && report.dirty) el.innerHTML = `<span class="pill error">Upload-Fehler</span> <small>${esc(report.syncError)}</small>`;
    else if (report.dirty) el.innerHTML = '<span class="pill pending">Noch nicht hochgeladen</span>';
    else el.innerHTML = `<span class="pill ok">Hochgeladen ${timeLabel(report.syncedAt)}</span>`;
  }
  editorHooks = {
    id: report.id,
    hash: location.hash,
    hasUnsaved: () => unsaved,
    discard,
    refresh: async () => {
      const fresh = await db.getReport(report.id);
      if (fresh) {
        for (const k of ['syncedAt', 'syncError', 'remoteDir', 'remoteFiles']) report[k] = fresh[k];
        report.dirty = fresh.dirty;
      }
      updateState();
    },
  };

  $('#menu-btn').onclick = (e) => {
    e.stopPropagation();
    openMenu([
      { icon: ICON.share, label: 'Als PDF teilen', run: () => shareReport(report) },
      ...(isDraft ? [] : [{ icon: ICON.cloud, label: 'Jetzt hochladen', run: () => (isConfigured(settings) ? runSync(true) : (location.hash = '#/einstellungen')) }]),
      // Fehlt ein Bericht im Repo, obwohl er hier als hochgeladen gilt: komplett neu schicken (1.83.1).
      ...(isDraft || report.dirty || !isConfigured(settings) || unsaved ? [] : [{ icon: ICON.sync, label: 'Erneut hochladen', run: () => erneutHochladen(report) }]),
      { icon: ICON.copy, label: 'Neuer Bericht mit diesen Angaben', run: () => duplicate(report) },
      { icon: ICON.trash, label: isDraft ? 'Verwerfen' : (report.art === 'aufmass' ? 'Aufmaß löschen' : 'Bericht löschen'), danger: true, run: () => (isDraft ? cancel() : removeReport(report, true)) },
    ]);
  };

  // ---------- Pläne der Baustelle markieren, Fotos auf dem Plan zuordnen ----------
  const planDateien = async () => (await db.filesFor(report.id)).filter((f) => f.planMarkierung && !pendingRemovals.has(f.id));
  // Fotos bekommen eine feste Nummer, sobald sie einem Plan zugeordnet werden können
  const fotosNummerieren = async () => {
    const fotos = (await db.filesFor(report.id)).filter((f) => f.type.startsWith('image/') && !f.fotoAufmass && !f.planMarkierung && !f.raumAufmass && !pendingRemovals.has(f.id));
    let max = Math.max(0, ...fotos.map((f) => f.fotoNr || 0));
    let neu = false;
    for (const f of fotos) {
      if (f.fotoNr) continue;
      f.fotoNr = ++max;
      await db.putFile(f);
      neu = true;
    }
    if (neu) { changed(); drawThumbs(); }
    return fotos.sort((a, b) => a.fotoNr - b.fotoNr);
  };
  const drawPlaene = async () => {
    const pm = await planDateien();
    $('#plan-section').hidden = !sitePlaene.length && !pm.length;
    $('#plan-neu').hidden = !sitePlaene.length;
    $('#plan-sum').textContent = pm.length ? String(pm.length) : '';
    $('#plan-markierungen').innerHTML = pm.map((f) => {
      const m = f.planMarkierung;
      const nr = pinNummern(m);
      return `<div class="pm-item" data-id="${f.id}">
        <button type="button" class="pm-bild"><img src="${objectUrl(f.blob)}" alt="" loading="lazy"></button>
        <div class="pm-text"><b>${esc(m.planName)}${m.seite > 1 ? ` · Seite ${m.seite}` : ''}</b>
          <small>${nr.length ? `Fotos: ${nr.join(', ')}` : 'Keine Fotos zugeordnet'}</small>
          <div class="pm-knoepfe"><button type="button" class="btn soft pm-edit">${ICON.pencil} Bearbeiten</button>
          <button type="button" class="icon-btn pm-weg" aria-label="Plan aus dem Bericht entfernen">${ICON.trash}</button></div></div>
      </div>`;
    }).join('');
    $$('#plan-markierungen .pm-item').forEach((el) => {
      const f = pm.find((x) => x.id === el.dataset.id);
      $('.pm-bild', el).onclick = () => openFile(f);
      $('.pm-edit', el).onclick = () => planBearbeiten({ datei: f });
      $('.pm-weg', el).onclick = async () => {
        if (!confirm(`Markierten Plan „${f.planMarkierung.planName}“ aus dem Bericht entfernen?`)) return;
        if (pendingAdds.delete(f.id)) await db.deleteFile(f.id);
        else pendingRemovals.add(f.id);
        changed();
        drawPlaene();
      };
    });
  };
  const planSiteLaden = async () => {
    const site = report.baustelleId ? await db.getSite(report.baustelleId) : null;
    const dateien = site ? await db.filesFor(planReportId(site.id)) : [];
    sitePlaene = (site?.plaene || []).filter((p) => planTauglich(p)).map((p) => ({ ...p, datei: dateien.find((d) => d.id === p.id) }));
    drawPlaene();
    drawThumbs();
  };
  // Plan (und bei PDFs die Seite) auswählen
  const planWaehlen = () => new Promise((resolve) => {
    if (sitePlaene.length === 1 && !istPdf(sitePlaene[0])) { resolve({ plan: sitePlaene[0], seite: 1 }); return; }
    const { sheet, close } = openSheet(`<h2>Welcher Plan?</h2>
      <div class="pick-list">${sitePlaene.map((p) => `<button type="button" class="pick" data-id="${p.id}">${ICON.plan}<span><b>${esc(p.name)}</b>${p.datei ? '' : '<small>Noch nicht auf diesem Handy, bitte abgleichen</small>'}</span></button>`).join('')}</div>`);
    $$('.pick', sheet).forEach((b) => {
      b.onclick = async () => {
        const plan = sitePlaene.find((p) => p.id === b.dataset.id);
        if (!plan.datei) { toast('Der Plan ist auf diesem Handy noch nicht da. Bitte abgleichen.'); return; }
        let seite = 1;
        if (istPdf(plan)) {
          const n = await pdfSeiten(plan.datei.blob).catch(() => 1);
          if (n > 1) {
            seite = await pdfSeitenAnsicht(plan.datei, { hinweis: 'Seite antippen, die im Bericht markiert werden soll. Mit zwei Fingern zoomen.', onSeite: () => true });
            if (!seite) return;
          }
        }
        close();
        resolve({ plan, seite });
      };
    });
  });
  // Markierten Plan neu anlegen oder weiter bearbeiten; pinNr setzt gleich ein Foto
  const planBearbeiten = async ({ datei = null, plan = null, seite = 1, pinNr = null } = {}) => {
    const m = datei?.planMarkierung;
    const quelle = m ? sitePlaene.find((p) => p.id === m.planId)?.datei || (await db.getFile(m.planId)) : plan?.datei;
    let basis;
    $('#sync-state').textContent = 'Plan wird geladen …';
    try {
      basis = quelle ? await planQuelleSicher(quelle, m ? m.seite : seite) : { blob: datei.blob, w: m.w, h: m.h, kachel: null, schliessen: () => {} };
    } catch (err) {
      toast(planFehlerText(err), 5000);
      updateState();
      return;
    }
    updateState();
    // Ohne Original-Plan auf dem Handy wird auf dem markierten Bild weitergezeichnet
    const formen = m ? (quelle ? formenSkalieren(m.formen || [], m, basis) : []) : [];
    const fotos = (await fotosNummerieren()).map((f) => ({ nr: f.fotoNr, url: objectUrl(f.blob) }));
    const name = m ? m.planName : plan.name.replace(/\.(pdf|png|jpe?g|webp|heic|gif)$/i, '');
    // Foto direkt im Plan aufnehmen oder vom Handy wählen: hängt am Bericht und bekommt eine Nummer
    const fotoNeu = async (datei) => {
      const [fid] = await addFiles([datei]);
      if (!fid) return null;
      const f = (await fotosNummerieren()).find((x) => x.id === fid);
      return f ? { nr: f.fotoNr, url: objectUrl(f.blob) } : null;
    };
    let res;
    try {
      res = await openMarkup(basis.blob, { mitFormen: true, formen, fotos, pinNr, titel: name, kachel: basis.kachel, fotoNeu });
    } finally {
      basis.schliessen();
    }
    if (!res) return;
    if (!res.blob?.size) { toast('Der markierte Plan konnte nicht gespeichert werden. Bitte noch einmal versuchen.', 5000); return; }
    const planMarkierung = { planId: m ? m.planId : plan.id, planName: name, seite: m ? m.seite : seite, w: res.w, h: res.h, formen: quelle ? res.formen : [...(m.formen || []), ...res.formen] };
    const dateiName = `plan-${slug(name)}${planMarkierung.seite > 1 ? `-s${planMarkierung.seite}` : ''}.jpg`;
    const fid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    try {
      if (datei && pendingAdds.has(datei.id)) {
        await zeitlimit(db.putFile({ ...datei, blob: res.blob, size: res.blob.size, planMarkierung }), 20000);
      } else {
        await zeitlimit(db.putFile({ id: fid, reportId: report.id, name: dateiName, type: 'image/jpeg', size: res.blob.size, blob: res.blob, addedAt: Date.now(), planMarkierung }), 20000);
        pendingAdds.add(fid);
        if (datei) pendingRemovals.add(datei.id); // Original bleibt bis zum Speichern
      }
    } catch (err) {
      toast(`Der markierte Plan konnte nicht gespeichert werden (${err.message}). Bitte noch einmal versuchen.`, 6000);
      return;
    }
    changed();
    drawPlaene();
  };
  $('#plan-neu').onclick = async () => {
    const w = await planWaehlen();
    if (w) planBearbeiten(w);
  };
  // Vom Foto aus: Plan wählen (vorhandene Markierung desselben Plans wird weiterverwendet)
  const fotoAufPlan = async (file) => {
    await fotosNummerieren();
    const nr = (await db.getFile(file.id))?.fotoNr;
    const w = await planWaehlen();
    if (!w) return;
    const vorhanden = (await planDateien()).find((f) => f.planMarkierung.planId === w.plan.id && f.planMarkierung.seite === w.seite);
    planBearbeiten(vorhanden ? { datei: vorhanden, pinNr: nr } : { ...w, pinNr: nr });
  };

  updateState();
  planSiteLaden();
}

let editorHooks = null;

// Pflichtangaben beim Rapport, bevor gespeichert werden darf.
const RAPPORT_PFLICHT = { zeiten: true, arbeiten: true, unterschrift: false };

// ---------- Bedenkenanmeldung (§ 4 Abs. 3 VOB/B) ----------

function signTitel(r) {
  if (r.art === 'aufmass') return 'Anerkannt (Unterschrift Auftraggeber)';
  if (r.art === 'bedenken') return 'Empfang bestätigt (Auftraggeber / Bauleitung)';
  return 'Unterschrift Bauherr';
}

function bedenkenHtml(r) {
  const an = (b) => (b ? 'true' : 'false');
  return `
      <section class="section bedenken-only" hidden>
        <h2>Empfänger</h2>
        <p class="hint" style="margin-top:0">Das Schreiben geht auf Deutsch an den Auftraggeber. Bitte die Texte auf Deutsch lassen.</p>
        <label class="field"><span>Auftraggeber</span><input type="text" id="bd-ag" data-field="auftraggeber" value="${esc(r.auftraggeber || '')}" placeholder="Firma bzw. Name"></label>
        <label class="field"><span>Anschrift</span><textarea data-field="bdAnschrift" rows="2" placeholder="Straße, PLZ Ort">${esc(r.bdAnschrift || '')}</textarea></label>
        <label class="field"><span>Ansprechpartner / Anrede</span><input type="text" data-field="bdAnrede" value="${esc(r.bdAnrede || '')}" placeholder="${esc(ANREDE)}"></label>
        <label class="field"><span>Unsere Leistung</span><input type="text" data-field="bdLeistung" value="${esc(r.bdLeistung || '')}" placeholder="z. B. Innenputz Erdgeschoss"></label>
      </section>

      <section class="section bedenken-only" hidden>
        <h2>Anlass</h2>
        <p class="hint" style="margin-top:0">Antippen übernimmt einen vorformulierten Text. Alles lässt sich danach ändern.</p>
        <div class="chips bd-anlaesse" id="bd-anlaesse">${ANLAESSE.map((a) =>
          `<button type="button" class="chip" data-anlass="${a.id}" aria-pressed="${an((r.bdAnlaesse || []).includes(a.id))}">${esc(a.label)}</button>`).join('')}</div>
        <div class="field" style="margin-top:14px"><span>Die Bedenken richten sich gegen</span>
          <div class="chips" id="bd-gegen">${GEGEN.map((g) =>
            `<button type="button" class="chip" data-gegen="${g.id}" aria-pressed="${an((r.bdGegen || []).includes(g.id))}">${esc(g.label)}</button>`).join('')}</div></div>
        <label class="field" id="bd-vorleister-feld"><span>Anderer Unternehmer (Vorleistung)</span><input type="text" data-field="bdVorleister" value="${esc(r.bdVorleister || '')}" placeholder="optional, z. B. Firma Muster Fensterbau"></label>
      </section>

      <section class="section bedenken-only" hidden>
        <h2>Sachverhalt</h2>
        <label class="field"><span>Was wurde festgestellt?</span><textarea id="bd-sachverhalt" data-field="bdSachverhalt" rows="4" placeholder="Wo, was, seit wann? Fotos unten anhängen.">${esc(r.bdSachverhalt || '')}</textarea></label>
        <label class="field"><span>Mögliche Folgen</span><textarea id="bd-folgen" data-field="bdFolgen" rows="3">${esc(r.bdFolgen || '')}</textarea></label>
        <label class="field"><span>Unser Vorschlag</span><textarea id="bd-vorschlag" data-field="bdVorschlag" rows="3">${esc(r.bdVorschlag || '')}</textarea></label>
      </section>

      <section class="section bedenken-only" hidden>
        <h2>Frist und Absender</h2>
        <label class="field" style="max-width:220px"><span>Antwort erbeten bis</span><input type="date" id="bd-frist" data-field="bdFrist" value="${esc(r.bdFrist || '')}"></label>
        <div class="chips bd-schalter">
          <button type="button" class="chip" id="bd-ruhen" aria-pressed="${an(r.bdRuhen !== false)}">Betroffene Arbeiten bis zur Antwort zurückstellen</button>
          <button type="button" class="chip" id="bd-behinderung" aria-pressed="${an(r.bdBehinderung)}">Zugleich Behinderung nach § 6 VOB/B anzeigen</button>
        </div>
        <label class="field" style="margin-top:14px"><span>Unterzeichner</span><input type="text" id="bd-unterzeichner" data-field="bdUnterzeichner" value="${esc(r.bdUnterzeichner || '')}" placeholder="Vor- und Nachname"></label>
        <div id="bd-sig"></div>
        <p class="hint">Vorlage nach dem Wortlaut der VOB/B, keine Rechtsberatung. Das PDF am besten gleich per E-Mail an den Auftraggeber schicken und den Versand aufheben, oder vor Ort den Empfang unten bestätigen lassen.</p>
      </section>`;
}

// Bedienung der Bedenkenanmeldung im Bericht; gibt eine Funktion zum Vorbelegen zurück.
function bedenkenBinden(report, { changed }) {
  report.bdAnlaesse ||= [];
  report.bdGegen ||= [];
  const feld = (k) => $(`[data-field="${k}"]`);
  const setzen = (k, v) => {
    report[k] = v;
    const el = feld(k);
    if (el) { el.value = v; if (el.tagName === 'TEXTAREA') autoGrow(el); }
  };
  const drawGegen = () => {
    $$('#bd-gegen [data-gegen]').forEach((b) => b.setAttribute('aria-pressed', report.bdGegen.includes(b.dataset.gegen)));
    $('#bd-vorleister-feld').hidden = !report.bdGegen.includes('vorleistung');
  };
  $$('#bd-anlaesse [data-anlass]').forEach((b) => {
    b.onclick = () => {
      const a = ANLAESSE.find((x) => x.id === b.dataset.anlass);
      const an = !report.bdAnlaesse.includes(a.id);
      report.bdAnlaesse = an ? [...report.bdAnlaesse, a.id] : report.bdAnlaesse.filter((x) => x !== a.id);
      b.setAttribute('aria-pressed', an);
      for (const [k, t] of [['bdSachverhalt', a.sachverhalt], ['bdFolgen', a.folgen], ['bdVorschlag', a.vorschlag]]) {
        setzen(k, an ? textDazu(report[k], t) : textWeg(report[k], t));
      }
      if (an) {
        for (const g of a.gegen) if (!report.bdGegen.includes(g)) report.bdGegen.push(g);
      } else {
        // „Wogegen“ nur zurücknehmen, wenn kein anderer gewählter Anlass es braucht
        const noch = new Set(ANLAESSE.filter((x) => report.bdAnlaesse.includes(x.id)).flatMap((x) => x.gegen));
        report.bdGegen = report.bdGegen.filter((g) => noch.has(g) || !a.gegen.includes(g));
      }
      drawGegen();
      changed();
    };
  });
  $$('#bd-gegen [data-gegen]').forEach((b) => {
    b.onclick = () => {
      const g = b.dataset.gegen;
      report.bdGegen = report.bdGegen.includes(g) ? report.bdGegen.filter((x) => x !== g) : [...report.bdGegen, g];
      drawGegen();
      changed();
    };
  });
  const schalter = (id, key, standard) => {
    const b = $(id);
    b.onclick = () => {
      const an = !(report[key] ?? standard);
      report[key] = an;
      b.setAttribute('aria-pressed', an);
      changed();
    };
  };
  schalter('#bd-ruhen', 'bdRuhen', true);
  schalter('#bd-behinderung', 'bdBehinderung', false);
  const drawSig = () => {
    const u = report.bdSignatur;
    $('#bd-sig').innerHTML = u?.dataUrl
      ? `<div class="sign-done"><img src="${u.dataUrl}" alt="Unterschrift"><small>${esc(u.name || '')}</small></div>
         <div class="row two"><button type="button" class="btn soft" id="bd-sig-btn">Neu unterschreiben</button>
         <button type="button" class="btn ghost" id="bd-sig-del">Entfernen</button></div>`
      : '<button type="button" class="btn soft block" id="bd-sig-btn">Selbst unterschreiben</button>';
    $('#bd-sig-btn').onclick = () => openSignature(report.bdUnterzeichner || settings.author || '', (res) => {
      report.bdSignatur = res;
      if (res.name) setzen('bdUnterzeichner', res.name);
      drawSig();
      changed();
    }, 'Unterschrift für das Schreiben');
    const del = $('#bd-sig-del');
    if (del) del.onclick = () => { if (confirm('Unterschrift entfernen?')) { report.bdSignatur = null; drawSig(); changed(); } };
  };
  drawGegen();
  drawSig();
  // Neue Bedenkenanmeldung: Absender, Frist und Auftraggeber (aus der Baustelle) vorschlagen
  return async () => {
    if (!report.bdUnterzeichner && settings.author) setzen('bdUnterzeichner', settings.author);
    if (!report.bdFrist) setzen('bdFrist', fristVorschlag(report.datum));
    if (!report.auftraggeber && report.baustelleId) {
      const site = await db.getSite(report.baustelleId);
      if (site?.kunde && !report.auftraggeber) setzen('auftraggeber', site.kunde);
    }
  };
}

function rapportFehlt(r) {
  if (r.art !== 'rapport') return null;
  if (RAPPORT_PFLICHT.zeiten) {
    if (!r.mitarbeiter.length) return { text: 'Rapport: Bitte zuerst Personal mit Beginn und Ende eintragen.', sel: '#add-crew' };
    const i = r.mitarbeiter.findIndex((e) => !e.beginn || !e.ende);
    if (i >= 0) return { text: `Rapport: Bei ${r.mitarbeiter[i].name || 'einer Person'} fehlt ${!r.mitarbeiter[i].beginn ? 'Beginn' : 'Ende'}.`, sel: `#crew .crew[data-i="${i}"]` };
  }
  if (RAPPORT_PFLICHT.arbeiten && !(r.taetigkeiten || '').trim()) return { text: 'Rapport: Bitte eintragen, welche Arbeiten ausgeführt wurden.', sel: '[data-field=taetigkeiten]' };
  if (RAPPORT_PFLICHT.unterschrift && !r.unterschrift?.dataUrl) return { text: 'Rapport: Bitte zuerst vom Bauherrn unterschreiben lassen.', sel: '#sign-box' };
  return null;
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.max(el.scrollHeight + 2, 96)}px`;
}

function openFile(file, liste = null) {
  // Fotos in der Plan-Ansicht: mit zwei Fingern oder + und − zoomen, mit der Hand verschieben.
  // Mit liste (alle Anhänge des Berichts) lässt sich wie in einer Galerie zum nächsten Foto wischen.
  // PDFs gehören mit in die Galerie, wenn eine Liste da ist (Anhänge im Bericht).
  if (file.type.startsWith('image/') || (liste && istPdf(file))) {
    let dateien = galerieTauglich(liste);
    let i = dateien.findIndex((f) => f.id === file.id);
    if (i < 0) { dateien = [file]; i = 0; }
    fotoGalerie(dateien, i, { nurPfeile: istPdf }); // Dokumente nur mit den Pfeilen, Fotos auch wischen
    return;
  }
  // Excel, Word & Co.: in der installierten App führt ein Download-Link auf dem iPhone ins Leere,
  // deshalb eine eigene Ansicht (Tabellen direkt lesbar) mit „In anderer App öffnen“
  if (!istPdf(file)) { dateiAnsicht(file); return; }
  dateiHerunterladen(file);
}

function dateiHerunterladen(file) {
  const a = document.createElement('a');
  a.href = objectUrl(file.blob);
  a.download = file.name;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// Am PC (Chrome/Edge) speichert „Speichern“ in einen festen Ablage-Ordner (ablage.js). Handys haben das
// nicht (iPhone-Safari, Android): dort bleibt es beim Teilen-Menü.
const kannSpeichernUnter = ablageMoeglich;

// Datei am PC in den Ablage-Ordner legen; ohne Ordner-Zugriff als Download.
async function dateiSpeichern(blob, name, nachher) {
  if (kannSpeichernUnter) {
    try {
      const ordner = await inAblageSpeichern(blob, name);
      if (!ordner) return; // Auswahl abgebrochen
      toast(`Gespeichert in „${ordner}“: ${sichererName(name)}`, 3500);
      nachher?.();
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
      // Ordner nicht erreichbar: unten als Download speichern
    }
  }
  dateiHerunterladen({ blob, name });
  toast('Datei liegt im Ordner „Downloads“.', 3500);
}

// Zeile unter den Knöpfen: wohin gespeichert wird, mit „Ordner ändern“
async function ablageZeile(view) {
  const el = $('.pdfv-ablage', view);
  if (!el) return;
  const ordner = await ablageOrdner();
  el.innerHTML = ordner
    ? `<small>Speichert in den Ordner <b>${esc(ordner.name)}</b></small><button type="button" class="link-btn">Ordner ändern</button>`
    : '<small>Beim ersten Speichern einen Ordner auf dem PC wählen. Danach landet alles dort.</small>';
  const knopf = $('button', el);
  if (knopf) knopf.onclick = async () => { try { if (await ablageWaehlen()) ablageZeile(view); } catch { toast('Ordner konnte nicht gewählt werden.'); } };
}

// Datei an eine andere App weitergeben (iPhone/Android: Teilen-Menü, z. B. Excel oder Numbers)
async function dateiWeitergeben(file) {
  const f = new File([file.blob], file.name, { type: file.type || 'application/octet-stream' });
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: file.name }); } catch (e) { if (e.name !== 'AbortError') toast('Öffnen hat nicht geklappt.'); }
    return;
  }
  dateiHerunterladen(file);
}

async function dateiAnsicht(file) {
  const tabelle = istTabelle(file);
  const view = document.createElement('div');
  view.className = 'pdf-view tab-view';
  view.innerHTML = `
    <header><button type="button" class="icon-btn" id="tabv-zu" aria-label="Zurück">${ICON.back}</button>
      <div><b>${esc(file.name)}</b><small>${esc(formatBytes(file.size || file.blob.size))}</small></div>
      ${tabelle ? '<div class="pdfv-zoom"><button type="button" data-z="-1" aria-label="Verkleinern">−</button><button type="button" data-z="1" aria-label="Vergrößern">+</button></div>' : ''}</header>
    <div class="tab-blaetter" hidden></div>
    <div class="tab-inhalt"><p class="hint tab-meldung">${tabelle ? 'Wird geladen …' : istAltesExcel(file)
      ? 'Diese ältere Excel-Datei (.xls) kann die App nicht selbst anzeigen. Unten auf „In anderer App öffnen“ tippen, z. B. mit Excel oder Numbers.'
      : 'Diese Datei kann die App nicht selbst anzeigen. Unten auf „In anderer App öffnen“ tippen.'}</p></div>
    <footer>${kannSpeichernUnter
      ? `<div class="pdfv-knoepfe"><button type="button" class="btn primary" id="tabv-speichern">${ICON.save} Speichern</button>
        <button type="button" class="btn ghost" id="tabv-teilen">${ICON.share} Teilen</button></div><div class="pdfv-ablage"></div>`
      : `<button type="button" class="btn primary block" id="tabv-teilen">${ICON.share} In anderer App öffnen</button>`}</footer>`;
  document.body.appendChild(view);
  document.body.classList.add('no-scroll');
  $('#tabv-zu', view).onclick = () => { view.remove(); document.body.classList.remove('no-scroll'); };
  $('#tabv-teilen', view).onclick = () => dateiWeitergeben(file);
  const tabSpeichern = $('#tabv-speichern', view);
  if (tabSpeichern) tabSpeichern.onclick = () => dateiSpeichern(file.blob, file.name, () => ablageZeile(view));
  ablageZeile(view);
  if (!tabelle) return;
  const inhalt = $('.tab-inhalt', view);
  let blaetter;
  try {
    blaetter = await tabelleLesen(file);
  } catch (err) {
    $('.tab-meldung', view).textContent = `Die Tabelle lässt sich nicht anzeigen (${err.message}). Unten auf „In anderer App öffnen“ tippen.`;
    return;
  }
  const buchstabe = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const zeigen = (b) => {
    const breite = Math.max(1, ...b.zeilen.map((z) => z.length));
    inhalt.innerHTML = b.zeilen.length
      ? `<table class="tab-tabelle"><thead><tr><th></th>${Array.from({ length: breite }, (_, i) => `<th>${buchstabe(i)}</th>`).join('')}</tr></thead>
        <tbody>${b.zeilen.map((z, r) => `<tr><th>${r + 1}</th>${Array.from({ length: breite }, (_, i) => `<td>${esc(z[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>
        ${b.gekuerzt ? `<p class="hint tab-meldung">Die Tabelle ist sehr groß; gezeigt werden die ersten ${MAX_ZEILEN} Zeilen und ${MAX_SPALTEN} Spalten. Alles: „In anderer App öffnen“.</p>` : ''}`
      : '<p class="hint tab-meldung">Dieses Blatt ist leer.</p>';
    inhalt.scrollTo(0, 0);
  };
  if (blaetter.length > 1) {
    const leiste = $('.tab-blaetter', view);
    leiste.hidden = false;
    leiste.innerHTML = blaetter.map((b, i) => `<button type="button" class="chip" data-i="${i}" aria-pressed="${i === 0}">${esc(b.name)}</button>`).join('');
    $$('.chip', leiste).forEach((c) => {
      c.onclick = () => {
        $$('.chip', leiste).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
        zeigen(blaetter[Number(c.dataset.i)]);
      };
    });
  }
  zeigen(blaetter[0]);
  // Größe: Knöpfe oder zwei Finger; der Punkt zwischen den Fingern bleibt ungefähr stehen
  let groesse = 13;
  const groesseSetzen = (g, mx = inhalt.clientWidth / 2, my = inhalt.clientHeight / 2) => {
    const neu = Math.min(40, Math.max(6, g));
    const f = neu / groesse;
    const x = (inhalt.scrollLeft + mx) * f - mx;
    const y = (inhalt.scrollTop + my) * f - my;
    groesse = neu;
    inhalt.style.fontSize = `${neu}px`;
    inhalt.scrollLeft = x;
    inhalt.scrollTop = y;
  };
  $$('.pdfv-zoom button', view).forEach((b) => { b.onclick = () => groesseSetzen(groesse * (b.dataset.z === '1' ? 1.25 : 0.8)); });
  let pinch = null;
  const abstand = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
  inhalt.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();
    pinch = { d0: abstand(e.touches), g0: groesse };
  }, { passive: false });
  inhalt.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const r = inhalt.getBoundingClientRect();
    const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
    const my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
    groesseSetzen(pinch.g0 * (abstand(e.touches) / pinch.d0), mx, my);
  }, { passive: false });
  inhalt.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
  view.addEventListener('gesturestart', (e) => e.preventDefault());
}

// Bericht als PDF mit eingebauten Fotos teilen (Mail, WhatsApp …).
async function shareReport(report) {
  // Der Administrator gibt seine korrigierte Fassung weiter (ohne Markierung), alle anderen ihren Bericht.
  report = fuerAdmin(report);
  toast('PDF wird erstellt …', 6000);
  let file;
  let extras = [];
  try {
    const files = await db.filesFor(report.id);
    const pdf = await buildPdf(report, files, settings.author);
    file = new File([pdf], pdfFileName(report), { type: 'application/pdf' });
    // Andere Dokumente (z. B. Lieferscheine als PDF) werden mitgeschickt; Fotos stecken schon im PDF.
    extras = files.filter((f) => !f.type.startsWith('image/')).map((f) => new File([f.blob], f.name, { type: f.type }));
  } catch (err) {
    toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
    return;
  }
  hideToast();
  const title = `${artLabel(report)} ${formatDate(report.datum)}${report.baustelle ? ` – ${report.baustelle}` : ''}`;
  await sharePdfFile(file, title, extras, { abrechnen: report.art === 'rapport' && isAdmin() ? [report.id] : [] });
}

// PDF erst in der App ansehen; Teilen/Speichern über den Knopf unten.
let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', location.href).href;
  }
  return pdfjs;
}

async function sharePdfFile(file, title, extras, { abrechnen = [] } = {}) {
  const share = async () => {
    const all = [file, ...extras];
    const list = navigator.canShare?.({ files: all }) ? all : [file];
    if (navigator.canShare?.({ files: list })) await navigator.share({ title, files: list });
    else openFile({ name: file.name, type: file.type, blob: file });
  };
  const view = document.createElement('div');
  view.className = 'pdf-view';
  view.innerHTML = `
    <header><button type="button" class="icon-btn" id="pdfv-close" aria-label="Zurück">${ICON.back}</button>
      <div><b>${esc(title)}</b><small id="pdfv-info">${esc(formatBytes(file.size))}</small></div>
      <div class="pdfv-zoom"><button type="button" data-z="-1" aria-label="Verkleinern">−</button><button type="button" data-z="1" aria-label="Vergrößern">+</button></div></header>
    <div class="pdf-pages" id="pdfv-pages"><p class="hint" style="text-align:center;margin-top:40px">PDF wird geladen …</p></div>
    <footer>${abrechnen.length ? `<div class="toggle pdfv-abg"><span><b>Abgerechnet</b><small>${abrechnen.length === 1 ? 'Dieser Rapport' : `Alle ${abrechnen.length} Rapporte in diesem PDF`}</small></span>
        <label class="switch"><input type="checkbox" id="pdfv-abg" ${abrechnen.every((id) => istAbgerechnet(id)) ? 'checked' : ''}><i></i></label></div>` : ''}
      ${kannSpeichernUnter
        ? `${extras.length ? `<div class="pdfv-extras"><small>Auch dabei:</small>${extras.map((x, i) => `<button type="button" class="btn ghost" data-extra="${i}">${ICON.save} ${esc(x.name)}</button>`).join('')}</div>` : ''}
          <div class="pdfv-knoepfe"><button type="button" class="btn primary" id="pdfv-save">${ICON.save} Speichern</button>
          <button type="button" class="btn ghost" id="pdfv-share">${ICON.share} Teilen</button></div><div class="pdfv-ablage"></div>`
        : `<button type="button" class="btn primary block" id="pdfv-share">${ICON.share} Teilen oder speichern</button>`}</footer>`;
  document.body.appendChild(view);
  document.body.classList.add('no-scroll');
  let closed = false;
  let pdfDok = null;
  const close = () => { closed = true; view.remove(); document.body.classList.remove('no-scroll'); pdfDok?.destroy(); };
  $('#pdfv-close', view).onclick = () => { close(); if ((location.hash || '#/') === '#/') renderList(); };
  const abgEl = $('#pdfv-abg', view);
  if (abgEl) abgEl.onchange = () => abgerechnetUmschalten(abrechnen, abgEl.checked);
  $('#pdfv-share', view).onclick = async () => {
    try { await share(); } catch (e) { if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt.'); }
  };
  const speichernEl = $('#pdfv-save', view);
  const nachSpeichern = () => ablageZeile(view);
  if (speichernEl) speichernEl.onclick = () => dateiSpeichern(file, file.name, nachSpeichern);
  $$('[data-extra]', view).forEach((b) => { b.onclick = () => { const x = extras[Number(b.dataset.extra)]; dateiSpeichern(x, x.name, nachSpeichern); }; });
  ablageZeile(view);

  const pages = $('#pdfv-pages', view);
  // Die App selbst ist nicht zoombar; das PDF wird mit + und − größer gezeichnet
  // (bei großer Stufe etwas weicher, damit das Handy nicht zu viel Bildspeicher braucht).
  const STUFEN = [1, 1.5, 2, 3];
  let stufe = 0;
  let zeichnenNr = 0;
  const zeichnen = async () => {
    const nr = ++zeichnenNr;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const breite = Math.min(pages.clientWidth - 16, 900) * STUFEN[stufe];
    const neu = [];
    for (let i = 1; i <= pdfDok.numPages; i++) {
      const page = await pdfDok.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const hoehe = (breite / base.width) * base.height;
      const k = Math.min(dpr, Math.sqrt(4e6 / (breite * hoehe)));
      const vp = page.getViewport({ scale: (breite / base.width) * k });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.style.width = `${breite}px`;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      page.cleanup();
      if (closed || nr !== zeichnenNr) { canvas.width = 0; return; }
      neu.push(canvas);
    }
    pages.querySelectorAll('canvas').forEach((c) => { c.width = 0; c.height = 0; });
    pages.replaceChildren(...neu);
    pages.classList.toggle('gezoomt', stufe > 0);
  };
  $$('.pdfv-zoom button', view).forEach((b) => {
    b.onclick = () => {
      const s = Math.min(STUFEN.length - 1, Math.max(0, stufe + Number(b.dataset.z)));
      if (s === stufe || !pdfDok) return;
      stufe = s;
      zeichnen().catch(() => {});
    };
  });
  try {
    const lib = await loadPdfJs();
    pdfDok = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    if (closed) { pdfDok.destroy(); return; }
    pages.innerHTML = '';
    $('#pdfv-info', view).textContent = `${pdfDok.numPages} ${pdfDok.numPages === 1 ? 'Seite' : 'Seiten'} · ${formatBytes(file.size)}`;
    await zeichnen();
  } catch (err) {
    // Vorschau geht nicht (z. B. sehr altes iOS): dann wie bisher teilen/öffnen
    if (closed) return;
    pages.innerHTML = `<p class="hint" style="text-align:center;margin-top:40px">Vorschau nicht möglich (${esc(err.message)}).<br>Tippe unten auf „Teilen oder speichern“.</p>`;
  }
}

async function erneutHochladen(report) {
  const fresh = await db.getReport(report.id);
  if (!fresh) return;
  fresh.dirty = true;
  fresh.syncError = null;
  await db.putReport(fresh);
  report.dirty = true;
  editorHooks?.refresh();
  await runSync(true);
}

async function duplicate(report) {
  const copy = newReport();
  for (const k of ['art', 'baustelleId', 'baustelle', 'adresse', 'auftrag', 'taetigkeiten', 'material']) copy[k] = report[k];
  copy.mitarbeiter = structuredClone(report.mitarbeiter || []);
  copy.abrechnung = report.abrechnung || 'regie';
  copy.maschinen = structuredClone((report.maschinen || []).map((m) => ({ bezeichnung: m.bezeichnung, stunden: '' })));
  drafts.set(copy.id, copy);
  location.hash = `#/bericht/${copy.id}`;
}

async function removeReport(report, saved) {
  if (!saved) {
    drafts.delete(report.id);
    editorHooks = null;
    location.hash = '#/';
    return;
  }
  const remote = report.remoteFiles?.length && isConfigured(settings);
  const question = remote
    ? `Bericht vom ${formatDate(report.datum)} löschen? Er wird auf dem Handy und im Repo gelöscht.`
    : `Bericht vom ${formatDate(report.datum)} löschen?`;
  if (!confirm(question)) return;
  if (remote) {
    try {
      await deleteRemote(settings, report);
    } catch (err) {
      if (!confirm(`Im Repo konnte nicht gelöscht werden (${err.message}). Nur auf dem Handy löschen?`)) return;
    }
  }
  await editorHooks?.discard();
  await db.deleteReport(report.id);
  if ((report.art || 'tagesbericht') === 'tagesbericht') await tagesStundenUebernehmen({ ...report, mitarbeiter: [] }, report);
  toast('Bericht gelöscht.');
  editorHooks = null;
  location.hash = (report.art || 'tagesbericht') === 'tagesbericht' ? `#/tag/${report.datum}` : '#/';
}

function openMenu(items) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.id = 'menu';
  menu.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon} ${esc(it.label)}</button>`).join('');
  document.body.appendChild(menu);
  menu.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeMenu();
    items[Number(b.dataset.i)].run();
  };
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }));
}

function closeMenu() {
  $('#menu')?.remove();
}

// ---------- Baustellen ----------

async function siteStats() {
  const stats = new Map();
  for (const r of await db.allReports()) {
    if (!r.baustelleId) continue;
    const s = stats.get(r.baustelleId) || { count: 0, hours: 0, last: '' };
    s.count++;
    s.hours += workedHours(r) || 0;
    if (r.datum > s.last) s.last = r.datum;
    stats.set(r.baustelleId, s);
  }
  return stats;
}

function siteCard(site, st) {
  const meta = st ? `${st.count} ${st.count === 1 ? 'Bericht' : 'Berichte'} · ${formatHours(st.hours)}` : 'Noch keine Berichte';
  return `<a class="scard ${site.archived ? 'archived' : ''}" href="#/baustelle/${encodeURIComponent(site.id)}">
      <div class="sicon">${ICON.pin}</div>
      <div class="body"><div class="title">${esc(site.name)}</div>
        ${site.adresse ? `<div class="preview">${esc(site.adresse)}</div>` : ''}
        <div class="meta">${meta}${site.auftrag ? ` · Nr. ${esc(site.auftrag)}` : ''}</div></div>
      ${ICON.chevron}</a>`;
}

async function renderSites() {
  appbar.innerHTML = `<h1>Baustellen</h1>${isAdmin() ? baustellenUmschalter('liste') : ''}`;
  const sites = await db.allSites();
  const stats = await siteStats();
  const active = sites.filter((s) => !s.archived);
  const done = sites.filter((s) => s.archived);
  if (!sites.length) {
    view.innerHTML = `<div class="empty">
        <h2>Noch keine Baustellen</h2>
        <p>Lege deine Baustellen einmal an. Beim Bericht wählst du sie dann nur noch aus.</p>
        <a class="btn primary" href="#/baustelle/neu">${ICON.plus} Neue Baustelle</a></div>`;
    baustellenUmschalterBinden();
    return;
  }
  view.innerHTML = `
    <a class="btn soft block" href="#/baustelle/neu" style="margin:6px 0 14px">${ICON.plus} Neue Baustelle</a>
    ${active.length ? `<div class="month"><span>Aktiv</span><span>${active.length}</span></div><div class="card-list">${active.map((s) => siteCard(s, stats.get(s.id))).join('')}</div>` : ''}
    ${done.length ? `<div class="month"><span>Abgeschlossen</span><span>${done.length}</span></div><div class="card-list">${done.map((s) => siteCard(s, stats.get(s.id))).join('')}</div>` : ''}`;
  baustellenUmschalterBinden();
}

// ---------- Baustellen-Zeitplan (nur Administrator) ----------
// Reiter Baustellen › Zeitplan: Umschalter Liste|Zeitplan steht seit 1.75.1 in der festen Kopfzeile,
// damit er auch bei heruntergescrollter Seite zu sehen ist. Aufträge mit Abschnitten als Balken über die Kalenderwochen
// (oder Tage), Plantafel je Person und Wochen-Auslastung. Rechnung in zeitplan.js.

const ZP_WOCHEN = 8;
const ZP_PX = 52 / 7; // eine Woche = 52 px
let zpAnsicht = 'baustellen';
let zpRaster = 'kw';
let zpStart = montagVon(today());
let zpTagWoche = montagVon(today());
let zpWoche = 0;
let zpFolgende = true;

const baustellenUmschalter = (aktiv) => `<div class="seg" id="bs-ansicht" role="radiogroup" aria-label="Ansicht">
    <button type="button" role="radio" data-ziel="#/baustellen" aria-checked="${aktiv === 'liste'}">Liste</button>
    <button type="button" role="radio" data-ziel="#/zeitplan" aria-checked="${aktiv === 'zeitplan'}">Zeitplan</button>
  </div>`;
function baustellenUmschalterBinden() {
  $$('#bs-ansicht [data-ziel]').forEach((b) => {
    b.onclick = () => { if (location.hash !== b.dataset.ziel) location.replace(b.dataset.ziel); };
  });
}

const zpTon = (p) => (p > 100 ? 'var(--danger)' : p >= 85 ? 'var(--ok)' : p >= 60 ? 'var(--warn)' : 'var(--ink-3)');
const zpWort = (p) => (p > 100 ? 'überbucht' : p >= 85 ? 'gut ausgelastet' : p >= 60 ? 'noch Luft' : 'viel Luft');
const zpProzent = (p) => (p >= 999 ? '–' : `${p} %`);
const zpZahl = (n) => Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
const zpName = (a) => a.baustelle || 'Ohne Baustelle';
// Kürzel für die Plantafel: Anfangsbuchstaben der ersten drei Wörter (MFH Seestraße → MS)
const zpKuerzel = (a) => (zpName(a).split(/[^A-Za-zÄÖÜäöüß0-9]+/).filter(Boolean).slice(0, 3).map((w) => w[0]).join('') || '?').toUpperCase();
function zpKw(mo) {
  return `KW ${kw(mo)}`;
}

function zpBalkenTeile(a) {
  const teile = abschnitteSortiert(a).filter((x) => x.von && x.bis);
  const g = geruestInfo(a);
  // Nur Gerüst: die Standzeit als eigener (gestreifter) Teil zwischen Auf- und Abbau
  if (a.art === 'geruest' && g && g.tage > 0) {
    const i = teile.findIndex((x) => x.typ === 'ab');
    teile.splice(i < 0 ? teile.length : i, 0, { id: 'stand', name: 'Standzeit', typ: 'stand', von: g.standVon, bis: g.standBis, leute: [] });
  }
  return teile;
}

function zpClip(von, bis, start) {
  const a = Math.max(0, tageZwischen(start, von));
  const b = Math.min(ZP_WOCHEN * 7, tageZwischen(start, bis) + 1);
  return b > a ? { l: a * ZP_PX, w: (b - a) * ZP_PX } : null;
}

async function renderZeitplan() {
  if (!isAdmin()) {
    location.replace('#/baustellen');
    return;
  }
  appbar.innerHTML = `<h1>Baustellen</h1>${baustellenUmschalter('zeitplan')}`;
  const people = await db.allPeople();
  const auftraege = alleAuftraege();
  const ansichten = [['baustellen', 'Baustellen'], ['personal', 'Personal'], ['auslastung', 'Auslastung']];
  let inhalt = '';
  if (zpAnsicht === 'baustellen' && zpRaster === 'tag') inhalt = zpTagHtml(auftraege, people);
  else if (zpAnsicht === 'baustellen') inhalt = zpGanttHtml(auftraege, people);
  else if (zpAnsicht === 'personal') inhalt = zpPersonalHtml(auftraege, people);
  else inhalt = zpAuslastungHtml(auftraege, people);
  view.innerHTML = `
    <div class="seg three" id="zp-ansicht" role="radiogroup" aria-label="Zeitplan-Ansicht" style="margin-bottom:12px">
      ${ansichten.map(([id, t]) => `<button type="button" role="radio" data-a="${id}" aria-checked="${zpAnsicht === id}">${t}</button>`).join('')}
    </div>
    <a class="btn soft block" href="#/zeitplan/neu" style="margin:0 0 12px">${ICON.plus} Einplanen</a>
    ${inhalt}`;
  baustellenUmschalterBinden();
  $$('#zp-ansicht [data-a]').forEach((b) => { b.onclick = () => { zpAnsicht = b.dataset.a; renderZeitplan(); }; });
  $$('[data-raster]').forEach((b) => { b.onclick = () => { zpRaster = b.dataset.raster; renderZeitplan(); }; });
  const nav = (id, fn) => { const b = $(id); if (b) b.onclick = () => { fn(); renderZeitplan(); }; };
  nav('#zp-prev', () => { zpStart = plusTage(zpStart, -28); });
  nav('#zp-next', () => { zpStart = plusTage(zpStart, 28); });
  nav('#zp-heute', () => { zpStart = montagVon(today()); zpTagWoche = zpStart; zpWoche = 0; });
  nav('#zpt-prev', () => { zpTagWoche = plusTage(zpTagWoche, -7); });
  nav('#zpt-next', () => { zpTagWoche = plusTage(zpTagWoche, 7); });
  $$('[data-auftrag]').forEach((el) => { el.onclick = () => zpAuftragZeigen(el.dataset.auftrag); });
  $$('[data-woche]').forEach((b) => { b.onclick = () => { zpWoche = Number(b.dataset.woche); renderZeitplan(); }; });
  $('.zp-wochen [aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  $$('[data-tagzelle]').forEach((b) => { b.onclick = () => zpTagZeigen(b.dataset.tagzelle, b.dataset.tag, people); });
  $$('[data-pzelle]').forEach((b) => { b.onclick = () => zpPersonWocheZeigen(b.dataset.pzelle, Number(b.dataset.w), auftraege, people); });
}

function zpRasterUmschalter() {
  return `<div class="seg zp-raster" role="radiogroup" aria-label="Zeitraster">
    <button type="button" role="radio" data-raster="kw" aria-checked="${zpRaster === 'kw'}">KW</button>
    <button type="button" role="radio" data-raster="tag" aria-checked="${zpRaster === 'tag'}">Tag</button></div>`;
}

function zpNavHtml(prev, next, titel, unter) {
  return `<div class="month-nav zp-nav">
      <button class="icon-btn" id="${prev}" aria-label="Zurück">${ICON.back}</button>
      <button type="button" class="zp-heute" id="zp-heute"><b>${titel}</b><small>${unter}</small></button>
      <button class="icon-btn" id="${next}" aria-label="Weiter"><span class="flip">${ICON.back}</span></button>
    </div>`;
}

const zpLeer = (text) => `<div class="empty" style="padding:28px 16px"><h2>Noch nichts eingeplant</h2><p style="margin:0">${text}</p></div>`;

function zpGanttHtml(auftraege, people) {
  const r = planRechnen(auftraege, people, zpStart, ZP_WOCHEN);
  const kopf = r.wochen.map((w) => `<div class="zp-h"><b>${zpKw(w.montag)}</b>${kurzDatum(w.montag)}</div>`).join('');
  const zeilen = [...r.aktiv].sort((a, b) => auftragVon(a).localeCompare(auftragVon(b))).map((a) => {
    const g = geruestInfo(a);
    const teile = zpBalkenTeile(a);
    let lane = '';
    if (g && a.art !== 'geruest') {
      const c = zpClip(g.von, g.bis, zpStart);
      if (c) lane += `<div class="zp-gband" style="left:${c.l}px;width:${c.w - 1}px"></div>`;
    }
    teile.forEach((t, i) => {
      const c = zpClip(t.von, t.bis, zpStart);
      if (!c) return;
      const vor = teile[i - 1];
      const nach = teile[i + 1];
      const erst = !vor || plusTage(vor.bis, 1) < t.von;
      const letzt = !nach || nach.von > plusTage(t.bis, 1);
      const kl = ['zp-teil', erst ? 'erst' : '', letzt ? 'letzt' : '', t.typ === 'warten' ? 'warten' : '', t.typ === 'stand' ? 'stand' : '',
        abschnittKonflikte(t, r).length ? 'konflikt' : ''].filter(Boolean).join(' ');
      const farbe = t.typ === 'warten' || t.typ === 'stand' ? '' : `background:${gewerkFarbe(t.gewerk)}`;
      lane += `<div class="${kl}" style="left:${c.l}px;width:${c.w}px;${farbe}" title="${esc(t.name)} ${kurzDatum(t.von)}–${kurzDatum(t.bis)}">${c.w >= 44 ? esc(t.name) : ''}</div>`;
    });
    return `<button type="button" class="zp-lbl" data-auftrag="${a.id}"><b>${esc(zpName(a))}</b><small>${a.art === 'geruest' ? '<span class="zp-tag">nur Gerüst</span>' : `${kurzDatum(auftragVon(a))}–${kurzDatum(auftragBis(a))}`}</small></button>
      <div class="zp-lane" data-auftrag="${a.id}">${lane}</div>`;
  }).join('');
  const last = r.wochen.map((w, i) => {
    const h = Math.max(3, (Math.min(w.prozent, 130) / 130) * 36);
    return `<div class="zp-lbar" style="left:${i * 52 + 7}px;height:${h}px;background:${zpTon(w.prozent)}"></div><div class="zp-lpct" style="left:${i * 52}px;color:${zpTon(w.prozent)}">${zpProzent(w.prozent)}</div>`;
  }).join('');
  return `<div class="section zp-karte">
    <div class="zp-kopf"><h2>Baustellen</h2>${zpRasterUmschalter()}</div>
    ${zpNavHtml('zp-prev', 'zp-next', `${zpKw(zpStart)} – ${zpKw(plusTage(zpStart, (ZP_WOCHEN - 1) * 7))}`, 'Antippen: heute')}
    ${r.aktiv.length ? `<div class="zp-scroll"><div class="zp-gt"><div class="zp-h zp-ecke"></div>${kopf}${zeilen}
      <div class="zp-lbl zp-fuss"><b>Auslastung</b><small>Plan / verfügbar</small></div><div class="zp-lane zp-last"><div class="zp-100" style="bottom:${6 + 36 * 100 / 130}px"></div>${last}</div>
    </div></div>
    <div class="zp-legende">${['Putz', 'Malerarbeiten', 'Trockenbau', 'Gerüstbau'].map((g) => `<span><i style="background:${gewerkFarbe(g)}"></i>${gewerkKurz(g)}</span>`).join('')}
      <span><i class="warten"></i>Trocknen / ohne Personal</span><span><i class="stand"></i>Gerüst steht</span><span><i class="konflikt"></i>Konflikt</span></div>
    <p class="hint">Zeile antippen: Abschnitte ansehen, verschieben oder bearbeiten.</p>`
    : zpLeer('In diesen Wochen ist keine Baustelle eingeplant. Tippe auf „Einplanen“.')}
  </div>`;
}

function zpTagHtml(auftraege, people) {
  const mo = zpTagWoche;
  const tage = TAGE_KURZ.map((n, i) => ({ n, s: plusTage(mo, i) }));
  const r = planRechnen(auftraege, people, mo, 1);
  const zeilen = [...r.aktiv].sort((a, b) => auftragVon(a).localeCompare(auftragVon(b))).map((a) => {
    const g = geruestInfo(a);
    const zellen = tage.map(({ s }) => {
      const ab = abschnitteSortiert(a).find((x) => x.von && x.von <= s && s <= x.bis);
      if (!istArbeitstag(s)) return `<div class="zp-dc aus"><small>${esc(feiertag(s) || '')}</small></div>`;
      if (ab?.typ === 'warten') return `<div class="zp-dc warten"><b>${esc(ab.name)}</b></div>`;
      if (ab) {
        const konflikt = (ab.leute || []).some((l) => {
          const p = r.personen.find((x) => x.id === l.personId);
          return p && r.personTag(p, s).konflikt;
        });
        return `<button type="button" class="zp-dc${konflikt ? ' konflikt' : ''}" style="background:${gewerkFarbe(ab.gewerk)}" data-tagzelle="${a.id}" data-tag="${s}"><b>${esc(ab.name)}</b>${(ab.leute || []).length}<small>Pers.</small></button>`;
      }
      if (a.art === 'geruest' && g && g.standVon <= s && s <= g.standBis) return '<div class="zp-dc stand"><b>Gerüst</b><small>steht</small></div>';
      return '<div class="zp-dc leer"></div>';
    }).join('');
    return `<button type="button" class="zp-lbl" data-auftrag="${a.id}"><b>${esc(zpName(a))}</b><small>${a.art === 'geruest' ? 'nur Gerüst' : ''}</small></button>${zellen}`;
  }).join('');
  const last = tage.map(({ s }) => {
    const p = istArbeitstag(s) ? r.tagAuslastung(s) : 0;
    return `<div class="zp-dl" style="color:${zpTon(p)}"><i style="height:${(Math.min(p, 130) / 130) * 28 + 3}px;background:${zpTon(p)}"></i>${istArbeitstag(s) ? zpProzent(p) : ''}</div>`;
  }).join('');
  return `<div class="section zp-karte">
    <div class="zp-kopf"><h2>Baustellen</h2>${zpRasterUmschalter()}</div>
    ${zpNavHtml('zpt-prev', 'zpt-next', zpKw(mo), `${kurzDatum(mo)}–${kurzDatum(plusTage(mo, 4))}`)}
    ${r.aktiv.length ? `<div class="zp-dt"><div></div>${tage.map(({ n, s }) => `<div class="zp-h"><b>${n}</b>${kurzDatum(s)}</div>`).join('')}${zeilen}
      <div class="zp-lbl zp-fuss"><b>Auslastung</b><small>pro Tag</small></div>${last}</div>
    <p class="hint">Zahl = Personen an dem Tag. Feld antippen: wer ist dort.</p>`
    : zpLeer('In dieser Woche ist keine Baustelle eingeplant.')}
  </div>`;
}

function zpTagZeigen(auftragId, s, people) {
  const a = alleAuftraege().find((x) => x.id === auftragId);
  if (!a) return;
  const ab = abschnitteSortiert(a).find((x) => x.von && x.von <= s && s <= x.bis);
  const r = planRechnen(alleAuftraege(), people, montagVon(s), 1);
  const zeilen = (ab?.leute || []).map((l) => {
    const p = r.personen.find((x) => x.id === l.personId);
    const k = p ? r.personTag(p, s).konflikt : null;
    return `<div class="kv"><span>${esc(l.name)}${k ? ` <b class="zp-rot">${k === 'urlaub' ? 'Urlaub' : 'doppelt'}</b>` : ''}</span><b>${zpZahl(l.stunden)} h</b></div>`;
  }).join('');
  const { sheet, close } = openSheet(`<h2>${esc(zpName(a))}</h2>
    <p class="hint" style="margin:-6px 0 12px">${weekday(s)}, ${formatDate(s)} · ${esc(ab?.name || '')}</p>
    <div class="section">${zeilen || '<p class="hint" style="margin:0">Niemand eingeteilt.</p>'}</div>
    <div class="attach-actions"><button type="button" class="btn ghost" id="zt-zu">Schließen</button><button type="button" class="btn soft" id="zt-auftrag">Baustelle öffnen</button></div>`);
  $('#zt-zu', sheet).onclick = close;
  $('#zt-auftrag', sheet).onclick = () => { close(); setTimeout(() => zpAuftragZeigen(a.id), 220); };
}

function zpPersonalHtml(auftraege, people) {
  const r = planRechnen(auftraege, people, zpStart, ZP_WOCHEN);
  if (!r.personen.length) return `<div class="section">${zpLeer('Lege zuerst unter Einstellungen › Personal deine Leute an und gib ihnen ein Gewerk.')}</div>`;
  const kopf = r.wochen.map((w) => `<div class="zp-h">${zpKw(w.montag)}</div>`).join('');
  let zeilen = '';
  for (const g of GEWERK_REIHE) {
    const ps = r.personen.filter((p) => gewerkVon(p) === g).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    if (!ps.length) continue;
    zeilen += `<div class="zp-grp" style="color:${gewerkFarbe(g)}">${gewerkKurz(g)}</div>`;
    for (const p of ps) {
      zeilen += `<div class="zp-plbl">${esc(p.name)}</div>`;
      r.wochen.forEach((w, i) => {
        const x = w.proPerson.find((y) => y.person.id === p.id);
        const ganzUrlaub = x.urlaubTage >= 5 || (x.frei === 0 && !x.plan);
        const kl = ['zp-zelle', x.plan ? 'belegt' : 'frei', ganzUrlaub && !x.plan ? 'urlaub' : '', x.konflikte.length ? 'konflikt' : ''].filter(Boolean).join(' ');
        const kz = x.auftraege.length > 2 ? `${x.auftraege.length} Bst.` : x.auftraege.map(zpKuerzel).join('·');
        const text = x.plan ? `<small>${esc(kz)}</small>${zpZahl(x.plan)}` : (ganzUrlaub ? 'U' : '–');
        zeilen += `<button type="button" class="${kl}" style="${x.plan ? `background:${gewerkFarbe(g)}` : ''}" data-pzelle="${p.id}" data-w="${i}" title="${esc(p.name)}: ${zpZahl(x.plan)} h von ${zpZahl(x.frei)} h">${text}</button>`;
      });
    }
  }
  return `<div class="section zp-karte">
    <div class="zp-kopf"><h2>Plantafel</h2><span class="hint" style="margin:0">Stunden je Woche</span></div>
    ${zpNavHtml('zp-prev', 'zp-next', `${zpKw(zpStart)} – ${zpKw(plusTage(zpStart, (ZP_WOCHEN - 1) * 7))}`, 'Antippen: heute')}
    <div class="zp-scroll"><div class="zp-pt"><div class="zp-h zp-ecke"></div>${kopf}${zeilen}</div></div>
    <div class="zp-legende"><span><i class="urlaub"></i>Urlaub</span><span><i class="konflikt"></i>Konflikt</span></div>
    <p class="hint">Im Feld stehen das Kürzel der Baustelle und die Stunden der Woche. Feld antippen für Einzelheiten. Das Gewerk stellst du unter Einstellungen › Personal ein.</p>
  </div>`;
}

function zpPersonWocheZeigen(personId, w, auftraege, people) {
  const r = planRechnen(auftraege, people, zpStart, ZP_WOCHEN);
  const woche = r.wochen[w];
  const x = woche?.proPerson.find((y) => y.person.id === personId);
  if (!x) return;
  const tage = woche.tage.map((s) => {
    const t = r.personTag(x.person, s);
    const wo = t.eintraege.map((e) => `${esc(zpName(e.auftrag))} · ${esc(e.abschnitt.name)} (${zpZahl(e.stunden)} h)`).join('<br>');
    const status = !istArbeitstag(s) ? esc(feiertag(s) || 'frei') : t.abwesend === 'urlaub' ? 'Urlaub' : t.abwesend === 'schule' ? 'Berufsschule' : '';
    return `<div class="kv zp-kv"><span><b>${weekday(s)} ${kurzDatum(s)}</b>${status ? ` <small>${status}</small>` : ''}${t.konflikt ? ' <b class="zp-rot">Konflikt</b>' : ''}<br>${wo || '<small>nicht eingeplant</small>'}</span></div>`;
  }).join('');
  const { sheet, close } = openSheet(`<h2>${esc(x.person.name)}</h2>
    <p class="hint" style="margin:-6px 0 12px">${zpKw(woche.montag)} · ${zpZahl(x.plan)} h von ${zpZahl(x.frei)} h verfügbar</p>
    <div class="section">${tage}</div>
    <button type="button" class="btn ghost block" id="zw-zu">Schließen</button>`);
  $('#zw-zu', sheet).onclick = close;
}

function zpAuslastungHtml(auftraege, people) {
  const r = planRechnen(auftraege, people, zpStart, ZP_WOCHEN);
  zpWoche = Math.min(zpWoche, ZP_WOCHEN - 1);
  const w = r.wochen[zpWoche];
  const chips = r.wochen.map((x, i) => `<button type="button" class="chip" data-woche="${i}" aria-pressed="${i === zpWoche}">${zpKw(x.montag)}</button>`).join('');
  const gewerke = GEWERK_REIHE.filter((g) => w.nachGewerk[g]).map((g) => {
    const v = w.nachGewerk[g];
    const p = v.frei ? Math.round((v.plan / v.frei) * 100) : (v.plan ? 999 : 0);
    return `<div class="kv"><span><i class="zp-punkt" style="background:${gewerkFarbe(g)}"></i>${gewerkKurz(g)} <small>(${v.personen})</small></span><b style="color:${zpTon(p)}">${zpZahl(v.plan)} / ${zpZahl(v.frei)} h · ${zpProzent(p)}</b></div>`;
  }).join('');
  const balken = r.wochen.map((x, i) => {
    const h = Math.round((Math.min(x.prozent, 130) / 130) * 124);
    const stapel = GEWERK_REIHE.filter((g) => x.nachGewerk[g]?.plan).map((g) => `<i style="flex:${x.nachGewerk[g].plan};background:${gewerkFarbe(g)}"></i>`).join('');
    return `<button type="button" class="zp-saeule${i === zpWoche ? ' gewaehlt' : ''}" data-woche="${i}" aria-label="${zpKw(x.montag)}: ${zpProzent(x.prozent)}"><span class="zp-stapel" style="height:${h}px">${stapel}</span><small>${kw(x.montag)}</small></button>`;
  }).join('');
  // Die Woche zählt alle fünf Tage; damit ein voll belegter einzelner Tag sichtbar ist, jeden Tag mit eigener Auslastung
  const tageZeile = w.tage.map((s, i) => {
    const p = istArbeitstag(s) ? r.tagAuslastung(s) : 0;
    return `<div class="zp-dl" style="color:${zpTon(p)}"><i style="height:${(Math.min(p, 130) / 130) * 28 + 3}px;background:${zpTon(p)}"></i>${istArbeitstag(s) ? zpProzent(p) : '–'}<small>${TAGE_KURZ[i]} ${kurzDatum(s)}</small></div>`;
  }).join('');
  const konflikte = w.proPerson.flatMap((x) => (x.konflikte.length ? [{ x, k: x.konflikte }] : []));
  const frei = w.proPerson.filter((x) => x.frei - x.plan >= 16);
  return `
    <div class="chips zp-wochen">${chips}</div>
    <div class="section">
      <h2>${zpKw(w.montag)} <span class="h-right hint" style="margin:0">${kurzDatum(w.montag)}–${kurzDatum(w.tage[4])}</span></h2>
      <div class="zp-gross"><b style="color:${zpTon(w.prozent)}">${zpProzent(w.prozent)}</b><span>${w.frei || w.plan ? zpWort(w.prozent) : 'niemand verfügbar'}</span></div>
      <div class="meter"><div style="height:100%;width:${Math.min(100, w.prozent)}%;background:${zpTon(w.prozent)}"></div></div>
      <p class="hint" style="margin:0">${zpZahl(w.plan)} h geplant von ${zpZahl(w.frei)} h verfügbar (${STUNDEN_TAG} h pro Arbeitstag, ohne Urlaub und Feiertage)</p>
      <div class="zp-tage">${tageZeile}</div>
    </div>
    <div class="section"><h2>Nach Gewerk</h2>${gewerke || '<p class="hint" style="margin:0">Noch kein Personal angelegt.</p>'}</div>
    <div class="section"><h2>Gerüst draußen <span class="h-right">${w.geruest.length} ${w.geruest.length === 1 ? 'Baustelle' : 'Baustellen'}</span></h2>
      <div class="zp-gross"><b>${zpZahl(w.geruestFlaeche)}</b><span>m²</span></div>
      ${w.geruest.map(({ a }) => `<div class="kv"><span>${esc(zpName(a))}${a.art === 'geruest' ? ' <span class="zp-tag">nur Gerüst</span>' : ''}</span><b>${a.flaeche ? `${esc(String(a.flaeche))} m²` : 'm² fehlt'}</b></div>`).join('')}</div>
    <div class="section"><h2>${ZP_WOCHEN} Wochen im Überblick</h2>
      <div class="zp-chart"><div class="zp-ref" style="bottom:${Math.round(16 + (100 / 130) * 124)}px"><span>100 %</span></div>${balken}</div></div>
    <div class="section"><h2>Konflikte</h2>${konflikte.length ? konflikte.map(({ x, k }) => `<div class="zp-alarm"><b>${esc(x.person.name)}</b> ${k[0].art === 'urlaub' ? 'hat Urlaub, ist aber eingeplant' : 'ist doppelt eingeplant'} (${kurzDatum(k[0].tag)}${k.length > 1 ? `–${kurzDatum(k[k.length - 1].tag)}` : ''})</div>`).join('') : '<div class="zp-alarm ok">Keine Konflikte in dieser Woche.</div>'}</div>
    <div class="section"><h2>Noch frei</h2>${frei.length ? frei.map((x) => `<div class="kv"><span>${esc(x.person.name)} <small>${gewerkKurz(gewerkVon(x.person))}</small></span><b>${zpZahl(x.frei - x.plan)} h</b></div>`).join('') : '<p class="hint" style="margin:0">Niemand hat mehr als 2 Tage frei.</p>'}</div>
    <div class="section"><h2>Material für diese Woche <span class="h-right">${w.material.length}</span></h2>${w.material.length ? w.material.map((m) => `<div class="kv"><span>${esc(m.text)}<br><small>${esc(zpName(m.auftrag))} · ${esc(m.abschnitt.name)}</small></span><b>${esc(String(m.menge || ''))} ${esc(m.einheit || '')}</b></div>`).join('') : '<p class="hint" style="margin:0">In dieser Woche wird kein Material gebraucht.</p>'}</div>`;
}

// Auftrag ansehen: Abschnitte, Konflikte, verschieben (z. B. bei Regen)
async function zpAuftragZeigen(id) {
  const people = await db.allPeople();
  const a = alleAuftraege().find((x) => x.id === id);
  if (!a) return;
  const { sheet, close } = openSheet('<div id="za" class="zp-sheet"></div>');
  const zeichnen = () => {
    const akt = alleAuftraege().find((x) => x.id === id) || a;
    const von = auftragVon(akt);
    const r = planRechnen(alleAuftraege(), people, montagVon(von || today()), Math.max(1, Math.ceil((tageZwischen(montagVon(von || today()), auftragBis(akt) || von || today()) + 1) / 7)));
    const g = geruestInfo(akt);
    $('#za', sheet).innerHTML = `<h2>${esc(zpName(akt))}${akt.art === 'geruest' ? ' <span class="zp-tag">nur Gerüst</span>' : ''}</h2>
      <p class="hint" style="margin:-6px 0 12px">${kurzDatum(von)}–${kurzDatum(auftragBis(akt))}${akt.auftraggeber ? ` · Auftraggeber: ${esc(akt.auftraggeber)}` : ''}</p>
      ${g ? `<div class="zp-info"><b>Gerüst${akt.flaeche ? ` ${esc(String(akt.flaeche))} m²` : ''}</b> · steht ${kurzDatum(g.von)}–${kurzDatum(g.bis)}<br>Standzeit ${kurzDatum(g.standVon)}–${kurzDatum(g.standBis)} = <b>${zpZahl(g.wochen)} Wochen</b>${akt.art === 'geruest' ? ` · Grundstandzeit ${g.grund} Wochen · <b style="color:${g.verlaengerung ? 'var(--warn)' : 'var(--ok)'}">${g.verlaengerung ? `${g.verlaengerung} ${g.verlaengerung === 1 ? 'Woche' : 'Wochen'} Verlängerung` : 'keine Verlängerung'}</b>` : ''}</div>` : ''}
      ${akt.notiz ? `<p class="hint" style="margin:0 0 10px">${esc(akt.notiz)}</p>` : ''}
      <div class="toggle" style="margin-bottom:6px"><span><b>Folgende Abschnitte mitverschieben</b><small>z. B. bei Regen alles eine Woche später</small></span>
        <label class="switch"><input type="checkbox" id="za-folgende" ${zpFolgende ? 'checked' : ''}><i></i></label></div>
      <div class="section">${abschnitteSortiert(akt).map((ab) => {
        const k = abschnittKonflikte(ab, r);
        return `<div class="zp-ab"><i class="zp-punkt${ab.typ === 'warten' ? ' warten' : ''}" style="${ab.typ === 'warten' ? '' : `background:${gewerkFarbe(ab.gewerk)}`}"></i>
          <span><b>${esc(ab.name || 'Abschnitt')}</b><small>${kurzDatum(ab.von)}–${kurzDatum(ab.bis)} · ${ab.typ === 'warten' ? 'ohne Personal' : `${(ab.leute || []).length} Pers.`}${(ab.material || []).length ? ` · ${ab.material.length} Material` : ''}</small>
          ${k.map((x) => `<small class="zp-rot">${esc(konfliktText(x))}</small>`).join('')}</span>
          <span class="zp-schieben"><button type="button" class="chip" data-schieb="${ab.id}" data-tage="-7" aria-label="Eine Woche früher">−1 Wo</button><button type="button" class="chip" data-schieb="${ab.id}" data-tage="7" aria-label="Eine Woche später">+1 Wo</button></span></div>`;
      }).join('')}</div>
      <div class="attach-actions"><button type="button" class="btn ghost" id="za-zu">Schließen</button><a class="btn primary" href="#/zeitplan/${encodeURIComponent(akt.id)}" id="za-edit">${ICON.pencil} Bearbeiten</a></div>`;
    $('#za-zu', sheet).onclick = close;
    $('#za-edit', sheet).onclick = () => close();
    $('#za-folgende', sheet).onchange = (e) => { zpFolgende = e.target.checked; };
    $$('[data-schieb]', sheet).forEach((b) => {
      b.onclick = () => {
        const tage = Number(b.dataset.tage);
        const neu = verschieben(alleAuftraege().find((x) => x.id === id), b.dataset.schieb, tage, zpFolgende);
        auftragSpeichern(neu);
        scheduleAutoSync(1500);
        toast(tage > 0 ? 'Eine Woche später gelegt.' : 'Eine Woche früher gelegt.');
        zeichnen();
        if (location.hash === '#/zeitplan') renderZeitplan();
      };
    });
  };
  zeichnen();
}

// ---------- Auftrag einplanen / bearbeiten ----------

async function renderAuftragEditor(id) {
  if (!isAdmin()) {
    location.replace('#/baustellen');
    return;
  }
  const isNew = id === 'neu';
  const vorhanden = isNew ? null : zeitplanLokal().auftraege[id];
  if (!isNew && (!vorhanden || vorhanden.geloescht)) {
    location.replace('#/zeitplan');
    return;
  }
  const people = await db.allPeople();
  let x = isNew ? null : JSON.parse(JSON.stringify(vorhanden));
  let vorlage = 'wdvs';
  let beginn = isNew ? naechsterArbeitstag(plusTage(today(), -1)) : auftragVon(x);
  const ausVorlage = () => {
    const v = VORLAGEN.find((y) => y.id === vorlage);
    const alt = x || neuerAuftrag();
    x = { ...alt, art: v.art || 'baustelle', abschnitte: abschnitteAusVorlage(v, beginn) };
  };
  if (isNew) ausVorlage();

  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small">${isNew ? 'Baustelle einplanen' : esc(zpName(x))}</h1>`;
  $('#back').onclick = () => (location.hash = '#/zeitplan');

  const standBox = () => {
    const g = geruestInfo(x);
    return g ? `<div class="zp-info">Standzeit ${kurzDatum(g.standVon)}–${kurzDatum(g.standBis)} = <b>${zpZahl(g.wochen)} Wochen</b>${x.art === 'geruest' ? `<br>Grundstandzeit ${g.grund} Wochen · <b style="color:${g.verlaengerung ? 'var(--warn)' : 'var(--ok)'}">${g.verlaengerung ? `${g.verlaengerung} ${g.verlaengerung === 1 ? 'Woche' : 'Wochen'} Verlängerung abrechnen` : 'keine Verlängerung'}</b>` : ''}<br><small>In der Standzeit ist kein eigenes Personal eingeplant.</small></div>` : '';
  };
  const zeichnen = () => {
    const von = auftragVon(x) || beginn;
    const r = planRechnen(alleAuftraege().filter((y) => y.id !== x.id).concat([x]), people, montagVon(von), Math.max(1, Math.ceil((tageZwischen(montagVon(von), auftragBis(x) || von) + 1) / 7)));
    const hatGeruest = (x.abschnitte || []).some((ab) => ab.typ === 'auf' || ab.typ === 'ab');
    view.innerHTML = `
      ${isNew ? `<div class="section"><h2>Vorlage</h2>
        <div class="chips" id="ae-vorlagen">${VORLAGEN.map((v) => `<button type="button" class="chip" data-v="${v.id}" aria-pressed="${v.id === vorlage}">${esc(v.name)}</button>`).join('')}</div>
        <label class="field" style="margin-top:12px"><span>Beginn</span><input type="date" id="ae-beginn" value="${beginn}"></label>
        <p class="hint">Die Vorlage legt alle Abschnitte ab dem Beginn hintereinander. Danach kannst du jeden Abschnitt ändern.</p></div>` : ''}
      <div class="section"><h2>${x.art === 'geruest' ? 'Gerüst für Fremdgewerk' : 'Baustelle'}</h2>
        <button type="button" class="site-pick" id="ae-site">${ICON.pin}<span><b>${x.baustelle ? esc(x.baustelle) : 'Baustelle wählen'}</b><small>${x.baustelle ? 'Antippen zum Ändern' : 'aus den Baustellen oder frei eintragen'}</small></span>${ICON.chevron}</button>
        ${x.art === 'geruest' ? `<label class="field" style="margin-top:12px"><span>Auftraggeber (Fremdgewerk)</span><input type="text" id="ae-ag" value="${esc(x.auftraggeber)}" placeholder="z. B. Dachdecker, Zimmerei"></label>` : ''}
        ${hatGeruest ? `<div class="row" style="margin-top:12px">
          <label class="field"><span>Gerüstfläche m²</span><input type="text" inputmode="decimal" id="ae-flaeche" value="${esc(String(x.flaeche || ''))}" placeholder="z. B. 280"></label>
          ${x.art === 'geruest' ? `<label class="field"><span>Grundstandzeit Wo.</span><input type="number" min="0" step="1" inputmode="numeric" id="ae-grund" value="${esc(String(x.grundWochen ?? GRUND_WOCHEN))}"></label>` : '<div></div>'}</div>` : ''}
        <div id="ae-stand">${standBox()}</div>
        <label class="field" style="margin-top:12px"><span>Notiz</span><input type="text" id="ae-notiz" value="${esc(x.notiz)}" placeholder="z. B. Abbau nach Freigabe"></label>
      </div>
      <div class="section"><h2>Abschnitte <span class="h-right hint" style="margin:0">antippen zum Ändern</span></h2>
        ${abschnitteSortiert(x).map((ab) => {
          const k = abschnittKonflikte(ab, r);
          return `<div class="zp-ab-zeile"><button type="button" class="zp-ab knopf" data-ab="${ab.id}"><i class="zp-punkt${ab.typ === 'warten' ? ' warten' : ''}" style="${ab.typ === 'warten' ? '' : `background:${gewerkFarbe(ab.gewerk)}`}"></i>
            <span><b>${esc(ab.name || 'Abschnitt')}</b><small>${ab.von ? `${kurzDatum(ab.von)}–${kurzDatum(ab.bis)} · ${arbeitstageIn(ab.von, ab.bis)} Arbeitstage` : 'Datum fehlt'} · ${ab.typ === 'warten' ? 'ohne Personal' : (ab.leute || []).length ? `${ab.leute.length} Pers.` : '<span class="zp-rot">noch niemand eingeteilt</span>'}${(ab.material || []).length ? ` · ${ab.material.length} Material` : ''}</small>
            ${k.map((y) => `<small class="zp-rot">${esc(konfliktText(y))}</small>`).join('')}</span>${ICON.chevron}</button>
            <button type="button" class="icon-btn zp-ab-weg" data-weg="${ab.id}" aria-label="Abschnitt entfernen" title="Abschnitt entfernen">${ICON.x}</button></div>`;
        }).join('') || '<p class="hint" style="margin:0 0 8px">Noch keine Abschnitte.</p>'}
        <button type="button" class="btn ghost block" id="ae-neu-ab" style="margin-top:8px">${ICON.plus} Abschnitt hinzufügen</button>
      </div>
      <div class="attach-actions" style="margin-top:4px">
        <button type="button" class="btn ghost" id="ae-abbrechen">Abbrechen</button>
        <button type="button" class="btn primary" id="ae-speichern">Speichern</button>
      </div>
      ${isNew ? '' : `<button type="button" class="btn danger del" id="ae-loeschen" style="margin-top:12px">${ICON.trash} Aus dem Zeitplan löschen</button>`}`;

    const felder = () => {
      const ag = $('#ae-ag');
      if (ag) x.auftraggeber = ag.value.trim();
      const fl = $('#ae-flaeche');
      if (fl) x.flaeche = fl.value.trim();
      const gr = $('#ae-grund');
      if (gr) x.grundWochen = Number(gr.value) >= 0 && gr.value !== '' ? Number(gr.value) : GRUND_WOCHEN;
      x.notiz = $('#ae-notiz').value.trim();
    };
    $$('#ae-vorlagen [data-v]').forEach((b) => {
      b.onclick = () => { felder(); vorlage = b.dataset.v; ausVorlage(); zeichnen(); };
    });
    const bg = $('#ae-beginn');
    if (bg) bg.onchange = () => { if (!bg.value) return; felder(); beginn = bg.value; ausVorlage(); zeichnen(); };
    $('#ae-site').onclick = () => {
      felder();
      openSitePicker(x.baustelleId, (site) => {
        x.baustelleId = site.id || null;
        x.baustelle = site.name;
        zeichnen();
      }, x.baustelleId ? '' : x.baustelle);
    };
    // Nur den Kasten mit der Standzeit neu zeichnen, damit der nächste Tipp (z. B. auf Speichern) nicht ins Leere geht
    const gr = $('#ae-grund');
    if (gr) gr.oninput = () => { felder(); $('#ae-stand').innerHTML = standBox(); };
    $$('[data-ab]').forEach((b) => {
      b.onclick = () => { felder(); zpAbschnittBearbeiten(x, x.abschnitte.find((ab) => ab.id === b.dataset.ab), people, zeichnen); };
    });
    // X hinter dem Abschnitt: entfernt ihn nur hier im Dialog, wirksam erst mit Speichern
    $$('[data-weg]').forEach((b) => {
      b.onclick = () => {
        const ab = x.abschnitte.find((y) => y.id === b.dataset.weg);
        if (!ab || !confirm(`Abschnitt „${ab.name || 'Abschnitt'}“ entfernen?`)) return;
        felder();
        x.abschnitte = x.abschnitte.filter((y) => y.id !== ab.id);
        zeichnen();
      };
    });
    $('#ae-neu-ab').onclick = () => {
      felder();
      const letzt = auftragBis(x);
      const von = letzt ? naechsterArbeitstag(letzt) : beginn;
      zpAbschnittBearbeiten(x, neuerAbschnitt({ von, bis: plusArbeitstage(von, 5) }), people, zeichnen, true);
    };
    $('#ae-abbrechen').onclick = () => (location.hash = '#/zeitplan');
    $('#ae-speichern').onclick = () => {
      felder();
      if (!x.baustelle) {
        toast('Bitte zuerst die Baustelle wählen.');
        return;
      }
      if (!x.abschnitte.length || x.abschnitte.some((ab) => !ab.von || !ab.bis)) {
        toast('Jeder Abschnitt braucht ein Von- und Bis-Datum.');
        return;
      }
      auftragSpeichern(x);
      scheduleAutoSync(1500);
      toast('Im Zeitplan gespeichert.');
      zpStart = montagVon(auftragVon(x));
      zpTagWoche = zpStart;
      location.hash = '#/zeitplan';
    };
    const del = $('#ae-loeschen');
    if (del) del.onclick = () => {
      if (!confirm(`${zpName(x)} aus dem Zeitplan löschen? Die Baustelle selbst und die Berichte bleiben.`)) return;
      auftragLoeschen(x.id);
      scheduleAutoSync(1500);
      location.hash = '#/zeitplan';
    };
  };
  zeichnen();
}

// Ein Abschnitt: Name, Gewerk, Art, Zeitraum, Leute mit Stunden pro Tag, Material
function zpAbschnittBearbeiten(auftrag, abschnitt, people, fertig, isNew = false) {
  const ab = JSON.parse(JSON.stringify(abschnitt));
  const personen = planPersonen(people).sort((a, b) => GEWERK_REIHE.indexOf(gewerkVon(a)) - GEWERK_REIHE.indexOf(gewerkVon(b)) || a.name.localeCompare(b.name, 'de'));
  const TYPEN_AB = [['arbeit', 'Arbeit'], ['auf', 'Gerüst aufbauen'], ['ab', 'Gerüst abbauen'], ['warten', 'Ohne Personal']];
  const { sheet, close } = openSheet('<div id="sa" class="zp-sheet"></div>');
  const box = () => $('#sa', sheet);
  const lesen = () => {
    const b = box();
    ab.name = $('#sa-name', b).value.trim();
    ab.von = $('#sa-von', b).value;
    ab.bis = $('#sa-bis', b).value;
    ab.leute = $$('.zp-person', b).filter((z) => $('input[type=checkbox]', z).checked).map((z) => {
      const p = personen.find((y) => y.id === z.dataset.p);
      const h = Number(String($('.zp-h-in', z).value).replace(',', '.'));
      return { personId: p.id, name: p.name, stunden: h > 0 ? Math.min(h, 12) : STUNDEN_TAG };
    });
    ab.material = $$('.zp-mat', b).map((z) => ({
      text: $('.m-text', z).value.trim(), menge: $('.m-menge', z).value.trim(), einheit: $('.m-einheit', z).value.trim(), kw: Number($('.m-kw', z).value) || (ab.von ? kw(ab.von) : ''),
    })).filter((m) => m.text);
  };
  const zeichnen = () => {
    // Belegung der Leute im Zeitraum durch andere Aufträge und Abschnitte
    const andere = alleAuftraege().filter((y) => y.id !== auftrag.id).concat([{ ...auftrag, abschnitte: auftrag.abschnitte.filter((y) => y.id !== ab.id) }]);
    const gueltig = ab.von && ab.bis && ab.bis >= ab.von;
    const r = gueltig ? planRechnen(andere, people, montagVon(ab.von), Math.ceil((tageZwischen(montagVon(ab.von), ab.bis) + 1) / 7)) : null;
    const hinweis = (p) => {
      if (!r) return '';
      const urlaub = [];
      const belegt = new Set();
      for (let s = ab.von; s <= ab.bis; s = plusTage(s, 1)) {
        const t = r.personTag(p, s);
        if (t.abwesend === 'urlaub') urlaub.push(s);
        t.eintraege.forEach((e) => belegt.add(zpName(e.auftrag)));
      }
      const teile = [];
      if (urlaub.length) teile.push(`<span class="zp-rot">Urlaub ${kurzDatum(urlaub[0])}${urlaub.length > 1 ? `–${kurzDatum(urlaub[urlaub.length - 1])}` : ''}</span>`);
      if (belegt.size) teile.push(`<span class="zp-gelb">auch bei ${esc([...belegt].join(', '))}</span>`);
      return teile.join(' · ');
    };
    const gewerkeChips = GEWERKE.map((g) => `<button type="button" class="chip" data-g="${g}" aria-pressed="${ab.gewerk === g}">${gewerkKurz(g)}</button>`).join('');
    const mitLeuten = ab.typ !== 'warten';
    let gruppe = null;
    const leute = personen.map((p) => {
      const l = (ab.leute || []).find((y) => y.personId === p.id);
      const g = gewerkVon(p);
      const kopf = g !== gruppe ? `<div class="zp-grp" style="color:${gewerkFarbe(g)}">${gewerkKurz(g)}</div>` : '';
      gruppe = g;
      return `${kopf}<label class="zp-person" data-p="${p.id}"><input type="checkbox" ${l ? 'checked' : ''}>
        <span><b>${esc(p.name)}</b><small>${esc(kategorieOf(p))}${hinweis(p) ? ` · ${hinweis(p)}` : ''}</small></span>
        <span class="zp-h-box"><input class="zp-h-in" type="text" inputmode="decimal" value="${zpZahl(l ? l.stunden : STUNDEN_TAG)}" aria-label="Stunden pro Tag"> h</span></label>`;
    }).join('');
    const material = (ab.material || []).map((m, i) => `<div class="zp-mat" data-i="${i}">
        <input class="m-text" type="text" value="${esc(m.text)}" placeholder="Material, z. B. Oberputz 2 mm">
        <input class="m-menge" type="text" inputmode="decimal" value="${esc(String(m.menge || ''))}" placeholder="Menge">
        <input class="m-einheit" type="text" value="${esc(m.einheit || '')}" placeholder="Einheit" list="zp-einheiten">
        <input class="m-kw" type="number" inputmode="numeric" value="${esc(String(m.kw || ''))}" placeholder="KW" aria-label="Kalenderwoche">
        <button type="button" class="icon-btn m-weg" aria-label="Material entfernen">${ICON.x}</button></div>`).join('');
    box().innerHTML = `<h2>${isNew ? 'Neuer Abschnitt' : 'Abschnitt bearbeiten'}</h2>
      <div class="section">
        <label class="field"><span>Name</span><input type="text" id="sa-name" value="${esc(ab.name)}" placeholder="z. B. Oberputz"></label>
        <div class="field"><span>Art</span><div class="chips" id="sa-typ">${TYPEN_AB.map(([id, t]) => `<button type="button" class="chip" data-t="${id}" aria-pressed="${ab.typ === id}">${t}</button>`).join('')}</div></div>
        ${mitLeuten ? `<div class="field"><span>Gewerk</span><div class="chips" id="sa-gewerk">${gewerkeChips}</div></div>` : '<p class="hint" style="margin:0 0 12px">Ohne Personal: z. B. Trocknen oder Standzeit. Verlängert die Baustelle, zählt aber nicht zur Auslastung.</p>'}
        <div class="row">
          <label class="field"><span>Von</span><input type="date" id="sa-von" value="${ab.von}"></label>
          <label class="field"><span>Bis</span><input type="date" id="sa-bis" value="${ab.bis}"></label>
        </div>
        <p class="hint" style="margin:-4px 0 0">${gueltig ? `${arbeitstageIn(ab.von, ab.bis)} Arbeitstage (Mo–Fr ohne Feiertage)` : '<span class="zp-rot">Bis darf nicht vor Von liegen.</span>'}</p>
      </div>
      ${mitLeuten ? `<div class="section"><h2>Leute <span class="h-right hint" style="margin:0">Stunden pro Tag</span></h2>${leute || '<p class="hint" style="margin:0">Noch kein Personal angelegt (Einstellungen › Personal).</p>'}</div>` : ''}
      <div class="section"><h2>Material</h2>${material}
        <datalist id="zp-einheiten">${['m²', 'lfm', 'm³', 'Stk', 'Sack', 'Eimer', 'Rolle', 'Palette', 'kg', 'l'].map((e) => `<option value="${e}">`).join('')}</datalist>
        <button type="button" class="btn ghost block" id="sa-mat">${ICON.plus} Material hinzufügen</button></div>
      <div class="attach-actions">
        <button type="button" class="btn ghost" id="sa-abbrechen">Abbrechen</button>
        <button type="button" class="btn primary" id="sa-ok">Übernehmen</button>
      </div>
      ${isNew ? '' : `<button type="button" class="btn danger del" id="sa-loeschen" style="margin-top:12px">${ICON.trash} Abschnitt entfernen</button>`}`;
    const b = box();
    $$('#sa-typ [data-t]', b).forEach((c) => {
      c.onclick = () => {
        lesen();
        ab.typ = c.dataset.t;
        if (ab.typ === 'auf' || ab.typ === 'ab') {
          ab.gewerk = 'Gerüstbau';
          if (!ab.name) ab.name = ab.typ === 'auf' ? 'Gerüst aufbauen' : 'Gerüst abbauen';
        }
        if (ab.typ === 'warten') { ab.gewerk = ''; ab.leute = []; if (!ab.name) ab.name = 'Trocknen'; }
        zeichnen();
      };
    });
    $$('#sa-gewerk [data-g]', b).forEach((c) => { c.onclick = () => { lesen(); ab.gewerk = ab.gewerk === c.dataset.g ? '' : c.dataset.g; zeichnen(); }; });
    ['#sa-von', '#sa-bis'].forEach((sel) => {
      $(sel, b).onchange = () => {
        const alt = ab.von;
        lesen();
        // Von verschoben: Bis um gleich viel mitnehmen, damit die Dauer bleibt
        if (sel === '#sa-von' && alt && ab.von && ab.bis) {
          const dauer = tageZwischen(alt, ab.bis);
          if (dauer >= 0) ab.bis = plusTage(ab.von, dauer);
        }
        zeichnen();
      };
    });
    $('#sa-mat', b).onclick = () => { lesen(); ab.material.push({ text: '', menge: '', einheit: '', kw: ab.von ? kw(ab.von) : '' }); zeichnen(); $$('.zp-mat .m-text', box()).pop()?.focus(); };
    $$('.m-weg', b).forEach((c) => {
      c.onclick = () => {
        lesen();
        const i = Number(c.closest('.zp-mat').dataset.i);
        ab.material = $$('.zp-mat', box()).map((z) => ({ text: $('.m-text', z).value.trim(), menge: $('.m-menge', z).value.trim(), einheit: $('.m-einheit', z).value.trim(), kw: Number($('.m-kw', z).value) || '' })).filter((_, j) => j !== i);
        zeichnen();
      };
    });
    $('#sa-abbrechen', b).onclick = close;
    $('#sa-ok', b).onclick = () => {
      lesen();
      if (!ab.von || !ab.bis || ab.bis < ab.von) {
        toast('Bitte Von und Bis richtig wählen.');
        return;
      }
      if (!ab.name) ab.name = ab.typ === 'warten' ? 'Trocknen' : 'Abschnitt';
      if (ab.typ === 'warten') ab.leute = [];
      const i = auftrag.abschnitte.findIndex((y) => y.id === ab.id);
      if (i >= 0) auftrag.abschnitte[i] = ab; else auftrag.abschnitte.push(ab);
      close();
      fertig();
    };
    const del = $('#sa-loeschen', b);
    if (del) del.onclick = () => {
      if (!confirm(`Abschnitt „${ab.name || 'Abschnitt'}“ entfernen?`)) return;
      auftrag.abschnitte = auftrag.abschnitte.filter((y) => y.id !== ab.id);
      close();
      fertig();
    };
  };
  zeichnen();
}

function siteFields(site) {
  return `
    <label class="field"><span>Name der Baustelle *</span><input type="text" name="name" value="${esc(site.name)}" placeholder="z. B. MFH Seestrasse" required></label>
    <label class="field"><span>Adresse</span><input type="text" name="adresse" value="${esc(site.adresse)}" placeholder="Strasse, Ort"></label>
    <div class="row">
      <label class="field"><span>Auftragsnummer</span><input type="text" name="auftrag" value="${esc(site.auftrag)}" placeholder="optional"></label>
      <label class="field"><span>Kunde / Bauherr</span><input type="text" name="kunde" value="${esc(site.kunde)}" placeholder="optional"></label>
    </div>`;
}

function readSiteFields(root, site) {
  for (const el of $$('[name]', root)) if (el.name in site) site[el.name] = el.value.trim();
  return site;
}

async function renderSiteEditor(id) {
  const isNew = id === 'neu';
  const site = isNew ? newSite() : await db.getSite(id);
  if (!site) {
    location.replace('#/baustellen');
    return;
  }
  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small">${isNew ? 'Neue Baustelle' : esc(site.name)}</h1>`;
  $('#back').onclick = () => (location.hash = '#/baustellen');

  const reports = isNew ? [] : (await db.allReports()).filter((r) => r.baustelleId === site.id);
  view.innerHTML = `
    <form id="site-form" class="section" onsubmit="return false">
      ${siteFields(site)}
      <label class="field"><span>Notizen</span><textarea name="notiz" rows="3" placeholder="Ansprechpartner, Zugang, Besonderheiten …">${esc(site.notiz)}</textarea></label>
      ${isNew ? '' : `<div class="toggle"><span><b>Abgeschlossen</b><small>Wird bei neuen Berichten nicht mehr angeboten</small></span>
        <label class="switch"><input type="checkbox" id="archived" ${site.archived ? 'checked' : ''}><i></i></label></div>`}
    </form>
    <section class="section" id="plaene-box">
      <h2>Pläne und Dokumente <span class="h-right" id="plaene-sum"></span></h2>
      ${isNew ? '<p class="hint" style="margin:0">Pläne kannst du anhängen, sobald die Baustelle gespeichert ist.</p>' : `
      <div id="plaene-liste" class="plan-liste"></div>
      <label class="btn soft block">${ICON.clip} Plan oder Dokument anhängen
        <input class="file-input" type="file" multiple accept="application/pdf,image/*,.pdf,.doc,.docx,.xls,.xlsx" id="plan-pick"></label>
      <p class="hint">PDF-Pläne und Bilder lassen sich später im Tagesbericht markieren. Dateien bis 25 MB.</p>`}
    </section>
    <button class="btn primary block" id="save-site">${isNew ? 'Baustelle speichern' : 'Änderungen speichern'}</button>
    ${reports.length ? `<button class="btn soft block" id="site-sum" style="margin-top:10px">${ICON.doc} Zusammenfassung als PDF</button>` : ''}
    ${reports.some((r) => r.art === 'rapport') ? `<button class="btn soft block" id="site-mat" style="margin-top:10px">${ICON.doc} Materialliste</button>` : ''}
    ${reports.length ? `<div class="month"><span>Berichte</span><span>${formatHours(reports.reduce((s, r) => s + (workedHours(r) || 0), 0))}</span></div>
      <div class="card-list">${reports.map((r) => `<a class="rcard" href="#/bericht/${encodeURIComponent(r.id)}">
        <div class="date"><b>${parseDate(r.datum).getDate()}</b><span>${weekday(r.datum).slice(0, 2)}</span></div>
        <div class="body"><div class="title">${formatDate(r.datum)}</div><div class="preview">${esc((r.taetigkeiten || r.bemerkungen || '').split('\n')[0])}</div></div>
        <div class="hours">${formatHours(workedHours(r))}</div></a>`).join('')}</div>` : ''}
    ${isNew ? '' : isAdmin()
      ? `<button class="btn danger del" id="delete-site" style="margin-top:20px">${ICON.trash} Baustelle löschen</button>`
      : '<p class="hint" style="margin-top:20px;text-align:center">Löschen darf nur der Administrator. Fertige Baustellen kannst du oben als abgeschlossen markieren.</p>'}`;

  const siteSum = $('#site-sum');
  if (siteSum) siteSum.onclick = () => openZusammenfassung({ baustelleId: site.id });
  const siteMat = $('#site-mat');
  if (siteMat) siteMat.onclick = () => openMaterialliste({ baustelleId: site.id });
  if (!isNew) planListeBinden(site);
  $('#save-site').onclick = async () => {
    readSiteFields($('#site-form'), site);
    if (!site.name) {
      toast('Bitte einen Namen für die Baustelle eingeben.');
      $('[name=name]').focus();
      return;
    }
    const box = $('#archived');
    if (box) site.archived = box.checked ? 1 : 0;
    await db.putSite(site);
    toast(isNew ? 'Baustelle gespeichert.' : 'Änderungen gespeichert.');
    location.hash = '#/baustellen';
  };
  const del = $('#delete-site');
  if (del) del.onclick = async () => {
    const hint = reports.length ? ` Die ${reports.length} Berichte dazu bleiben erhalten.` : '';
    if (!confirm(`Baustelle „${site.name}“ löschen?${hint}`)) return;
    await db.deleteSite(site.id);
    location.hash = '#/baustellen';
  };
}

// Pläne und Dokumente einer Baustelle: werden sofort gespeichert und beim Abgleich
// unter stammdaten/plaene/ ins Repo geladen. Entfernen darf nur der Administrator
// (oder wer den Plan gerade erst angehängt hat und noch nicht abgeglichen ist).
async function planListeBinden(site) {
  const zeichnen = async () => {
    const dateien = await db.filesFor(planReportId(site.id));
    const plaene = (site.plaene || []).map((p) => ({ p, f: dateien.find((d) => d.id === p.id) }));
    $('#plaene-sum').textContent = plaene.length ? String(plaene.length) : '';
    $('#plaene-liste').innerHTML = plaene.map(({ p, f }) => `
      <div class="plan-item" data-id="${p.id}">
        <button type="button" class="plan-oeffnen">${planTauglich(p) ? ICON.plan : ICON.doc}
          <span><b>${esc(p.name)}</b><small>${formatBytes(p.groesse || f?.size || 0)}${f ? '' : ' · wird beim Abgleich geladen'}${p.pfad ? '' : ' · noch nicht hochgeladen'}</small></span></button>
        ${isAdmin() || !p.pfad ? `<button type="button" class="icon-btn plan-weg" aria-label="Plan entfernen">${ICON.trash}</button>` : ''}
      </div>`).join('') || '<p class="hint" style="margin:0 0 12px">Noch keine Pläne angehängt.</p>';
    $$('#plaene-liste .plan-item').forEach((el) => {
      const p = site.plaene.find((x) => x.id === el.dataset.id);
      const f = dateien.find((d) => d.id === p.id);
      $('.plan-oeffnen', el).onclick = () => {
        if (!f) { toast('Der Plan ist auf diesem Handy noch nicht da. Bitte abgleichen.'); return; }
        if (!planTauglich(f)) { openFile(f); return; }
        // Alle Pläne der Baustelle wie in einer Galerie durchwischen
        const galerie = galerieTauglich(plaene.map((x) => x.f).filter(Boolean));
        const i = galerie.findIndex((d) => d.id === f.id);
        if (i < 0) planAnsehen(f); else fotoGalerie(galerie, i, { nurPfeile: () => true }); // Pläne: nur Pfeile
      };
      const weg = $('.plan-weg', el);
      if (weg) weg.onclick = async () => {
        if (!confirm(`„${p.name}“ von der Baustelle entfernen?`)) return;
        site.plaene = site.plaene.filter((x) => x.id !== p.id);
        if (p.pfad) planLoeschenMerken(p.pfad);
        if (f) await db.deleteFile(f.id);
        await db.putSite(site);
        scheduleAutoSync();
        zeichnen();
      };
    });
  };
  $('#plan-pick').onchange = async (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    for (const file of list) {
      if (file.size > MAX_FILE_BYTES) {
        toast(`„${file.name}“ ist größer als 25 MB und wurde nicht angehängt.`, 4000);
        continue;
      }
      const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      const type = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream');
      await db.putFile({ id, reportId: planReportId(site.id), name: file.name, type, size: file.size, blob: file, addedAt: Date.now() });
      site.plaene = [...(site.plaene || []), { id, name: file.name, typ: type, groesse: file.size, pfad: null, addedAt: Date.now() }];
    }
    if (list.length) {
      await db.putSite(site);
      scheduleAutoSync();
      toast(list.length === 1 ? 'Plan angehängt.' : `${list.length} Dateien angehängt.`);
    }
    zeichnen();
  };
  zeichnen();
}

// Plan in voller Schärfe ansehen: verschieben und zoomen. Mehrseitige PDFs zeigen alle
// Seiten untereinander, dort wird direkt mit zwei Fingern gezoomt.
async function planAnsehen(f) {
  if (istPdf(f)) {
    const n = await pdfSeiten(f.blob).catch(() => 1);
    if (n > 1) {
      await pdfSeitenAnsicht(f, { hinweis: 'Mit zwei Fingern zoomen.' });
      return;
    }
  }
  await planSeiteAnsehen(f, 1);
}

// Alle Seiten eines PDFs untereinander zum Blättern und Zoomen mit zwei Fingern. Die Bilder
// werden erst gezeichnet, wenn sie in die Nähe des Bildschirms kommen (Speicher auf dem iPhone),
// nach dem Zoomen werden die sichtbaren Seiten schärfer nachgezeichnet. Mit onSeite lässt sich
// eine Seite antippen: gibt onSeite(seite) true zurück, schließt die Ansicht und liefert die Seite.
async function pdfSeitenAnsicht(f, { hinweis = '', onSeite = null, blaettern = null, stand = null }) {
  let doc;
  try {
    doc = await pdfDokument(f.blob);
  } catch (err) {
    toast(`Der Plan lässt sich nicht öffnen (${err.message}).`, 4000);
    return null;
  }
  const formate = await Promise.all(Array.from({ length: doc.n }, (_, i) => doc.format(i + 1).catch(() => 1.414)));
  const view = document.createElement('div');
  view.className = 'ps-view';
  view.innerHTML = `
    <div class="mk-top">
      <button type="button" class="btn ghost ps-zu">Schließen</button>
      <b>${esc(f.name.replace(/\.[^.]+$/, ''))}</b>
      <span class="ps-anzahl">${doc.n} <span>Seiten</span></span>
    </div>
    ${hinweis ? `<p class="ps-hinweis">${esc(hinweis)}</p>` : ''}
    <div class="ps-liste"><div class="ps-inhalt">${formate.map((v, i) => `<div class="ps-seite${onSeite ? ' waehlbar' : ''}" data-s="${i + 1}">
      <div class="ps-bild" style="aspect-ratio: 1 / ${v.toFixed(4)}"></div>
      <span><span>Seite</span> ${i + 1} / ${doc.n}</span>
    </div>`).join('')}</div></div>${blaettern ? `
    <button type="button" class="mk-blatt mk-blatt-zurueck" aria-label="Vorige Datei"${blaettern.nr <= 1 ? ' hidden' : ''}>‹</button>
    <button type="button" class="mk-blatt mk-blatt-vor" aria-label="Nächste Datei"${blaettern.nr >= blaettern.anzahl ? ' hidden' : ''}>›</button>
    <div class="mk-blatt-nr">${blaettern.nr} / ${blaettern.anzahl}</div>` : ''}`;
  document.body.appendChild(view);
  const liste = $('.ps-liste', view);
  const inhalt = $('.ps-inhalt', view);
  const seiten = $$('.ps-seite', view);
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const urls = [];
  let offen = true;

  // Zoom: die Liste wird breiter, verschoben wird mit dem Finger wie gewohnt
  let zoom = 1;
  const grundBreite = () => Math.min(liste.clientWidth - 24, 720);
  const zoomSetzen = (z) => {
    zoom = Math.min(6, Math.max(1, z));
    inhalt.style.width = `${Math.round(grundBreite() * zoom)}px`;
  };
  zoomSetzen(1);
  // Galerie: beim Zurückwischen an derselben Stelle und mit demselben Zoom weiter
  if (stand) {
    zoomSetzen(stand.zoom);
    liste.scrollLeft = stand.left;
    liste.scrollTop = stand.top;
  }
  // Galerie: von der Seite hereingleiten, aus der gewischt wurde
  if (blaettern?.von) {
    liste.style.transform = `translateX(${blaettern.von * 60}px)`;
    liste.style.opacity = '0.3';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      liste.style.transition = 'transform .2s ease-out, opacity .2s ease-out';
      liste.style.transform = '';
      liste.style.opacity = '';
    }));
  }

  // Seiten zeichnen, eine nach der anderen; höchstens zwei Seiten bleiben scharf nachgezeichnet
  const breite = Math.min(1400, Math.round(grundBreite() * Math.min(2, dpr)));
  const warteschlange = [];
  const scharf = [];
  let zeichnet = false;
  const zeichnen = async (el, w) => {
    const b = await doc.bild(Number(el.dataset.s), w);
    if (!offen || !b.blob?.size) return;
    const url = URL.createObjectURL(b.blob);
    urls.push(url);
    const bild = $('.ps-bild', el);
    if (!el.basis) {
      el.basis = { url, w: b.w };
      bild.innerHTML = `<img src="${url}" alt="">`;
      return;
    }
    if (el.scharf) URL.revokeObjectURL(el.scharf.url);
    else scharf.push(el);
    el.scharf = { url, w: b.w };
    $('img', bild).src = url;
    while (scharf.length > 2) {
      const alt = scharf.shift();
      URL.revokeObjectURL(alt.scharf.url);
      alt.scharf = null;
      $('img', alt).src = alt.basis.url;
    }
  };
  const weiter = async () => {
    if (zeichnet) return;
    zeichnet = true;
    while (offen && warteschlange.length) {
      const { el, w } = warteschlange.shift();
      try {
        await zeichnen(el, w);
      } catch {
        if (!el.basis) $('.ps-bild', el).textContent = 'Seite lässt sich nicht anzeigen';
      }
    }
    zeichnet = false;
  };
  const beobachter = new IntersectionObserver((eintraege) => {
    eintraege.forEach((e) => {
      if (!e.isIntersecting) return;
      beobachter.unobserve(e.target);
      warteschlange.push({ el: e.target, w: breite });
    });
    weiter();
  }, { root: liste, rootMargin: '600px 0px' });
  seiten.forEach((el) => beobachter.observe(el));
  const nachschaerfen = () => {
    const sicht = liste.getBoundingClientRect();
    seiten.forEach((el) => {
      const r = $('.ps-bild', el).getBoundingClientRect();
      if (!el.basis || r.bottom < sicht.top || r.top > sicht.bottom) return;
      const bedarf = Math.min(4096, Math.round(r.width * dpr));
      if (bedarf > (el.scharf || el.basis).w * 1.2 && !warteschlange.some((j) => j.el === el)) warteschlange.push({ el, w: bedarf });
    });
    weiter();
  };

  // Zwei Finger: der Punkt zwischen den Fingern bleibt auf derselben Stelle der Seite
  let pinch = null;
  let pinchEnde = 0;
  const mitte = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  const abstand = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
  liste.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();
    const m = mitte(e.touches);
    // Seite unter (oder am nächsten an) den Fingern als Anker
    let anker = seiten[0];
    let best = Infinity;
    for (const el of seiten) {
      const r = el.getBoundingClientRect();
      const d = m.y < r.top ? r.top - m.y : m.y > r.bottom ? m.y - r.bottom : 0;
      if (d < best) { best = d; anker = el; }
      if (!d) break;
    }
    const r = anker.getBoundingClientRect();
    pinch = { z0: zoom, d0: abstand(e.touches), anker, fx: (m.x - r.left) / r.width, fy: (m.y - r.top) / r.height };
  }, { passive: false });
  liste.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const m = mitte(e.touches);
    zoomSetzen(pinch.z0 * (abstand(e.touches) / pinch.d0));
    const r = pinch.anker.getBoundingClientRect();
    liste.scrollLeft += r.left + pinch.fx * r.width - m.x;
    liste.scrollTop += r.top + pinch.fy * r.height - m.y;
  }, { passive: false });
  const pinchLos = (e) => {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    pinchEnde = Date.now();
    nachschaerfen();
  };
  liste.addEventListener('touchend', pinchLos);
  liste.addEventListener('touchcancel', pinchLos);
  let scrollPause = null;
  liste.addEventListener('scroll', () => {
    if (zoom <= 1.2) return;
    clearTimeout(scrollPause);
    scrollPause = setTimeout(nachschaerfen, 250);
  }, { passive: true });
  // iPhone: eigenes Zoomen der ganzen Seite verhindern
  const gesteStopp = (e) => e.preventDefault();
  view.addEventListener('gesturestart', gesteStopp);
  view.addEventListener('gesturechange', gesteStopp);

  return new Promise((resolve) => {
    const zu = (ergebnis) => {
      offen = false;
      beobachter.disconnect();
      clearTimeout(scrollPause);
      view.remove();
      urls.forEach((u) => URL.revokeObjectURL(u));
      doc.schliessen();
      resolve(ergebnis);
    };
    $('.ps-zu', view).onclick = () => zu(null);
    if (blaettern) {
      let gleitet = false;
      const blatt = (richtung) => {
        const ziel = blaettern.nr + richtung;
        if (gleitet || ziel < 1 || ziel > blaettern.anzahl) return;
        gleitet = true;
        const stand = { zoom, left: liste.scrollLeft, top: liste.scrollTop };
        liste.style.transition = 'transform .18s ease-in, opacity .18s ease-in';
        liste.style.transform = `translateX(${-richtung * liste.clientWidth}px)`;
        liste.style.opacity = '0.3';
        setTimeout(() => zu({ blaettern: richtung, stand }), 170);
      };
      $('.mk-blatt-vor', view).onclick = () => blatt(1);
      $('.mk-blatt-zurueck', view).onclick = () => blatt(-1);
      // Mit einem Finger deutlich zur Seite wischen (nicht hineingezoomt) wechselt die Datei,
      // außer bei Dokumenten (nurPfeile): dort nur mit den Pfeilen
      let start = null;
      if (!blaettern.nurPfeile) liste.addEventListener('touchstart', (e) => {
        start = e.touches.length === 1 && zoom <= 1.05 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      }, { passive: true });
      liste.addEventListener('touchend', (e) => {
        if (!start || e.touches.length) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        start = null;
        if (Math.abs(dx) > Math.min(80, liste.clientWidth / 5) && Math.abs(dx) > 2 * Math.abs(dy)) blatt(dx < 0 ? 1 : -1);
      });
    }
    if (onSeite) {
      seiten.forEach((el) => {
        el.onclick = async () => {
          if (Date.now() - pinchEnde < 500) return;
          const s = Number(el.dataset.s);
          if (await onSeite(s)) zu(s);
        };
      });
    }
  });
}

// Plan öffnen. Lässt sich die Datei auf diesem Handy nicht lesen (Safari verliert manchmal den
// Inhalt gespeicherter Dateien) und liegt der Plan im Repo, wird er einmal neu geholt und ersetzt.
async function planQuelleSicher(f, seite) {
  try {
    return await planQuelle(f, seite);
  } catch (err) {
    if (!f.hochgeladen || !isConfigured(settings) || !navigator.onLine) throw err;
    toast('Der Plan wird neu vom Repo geladen …', 3000);
    const blob = await planNeuHolen(settings, f.hochgeladen, f.type);
    const neu = { ...f, blob, size: blob.size };
    await db.putFile(neu);
    f.blob = (await db.getFile(f.id))?.blob || blob;
    f.size = blob.size;
    return planQuelle(f, seite);
  }
}

function planFehlerText(err) {
  if (err?.name === 'PlanDefekt') {
    return 'Der Plan ist auf diesem Handy beschädigt. Bitte mit Netz abgleichen oder den Plan neu anhängen.';
  }
  return `Der Plan lässt sich nicht öffnen (${err?.message || 'unbekannter Fehler'}). Bitte mit Netz noch einmal versuchen oder den Plan neu anhängen.`;
}

// Fotos und Pläne/PDFs nacheinander ansehen (wischen oder Pfeile); der dunkle Grund verhindert
// ein Aufblitzen der Seite beim Wechsel. Mehrseitige PDFs zeigen alle Seiten untereinander.
async function fotoGalerie(dateien, i, { nurPfeile = () => false } = {}) {
  const grund = dateien.length > 1 ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'mk-galerie-grund' })) : null;
  const staende = new Map(); // je Datei: wo und wie weit gezoomt sie verlassen wurde
  // Seitenzahl der PDFs und die Bilder der Nachbarn vorab laden, damit der Wechsel ohne Pause geht
  const seitenZahl = new Map();
  const seitenVon = (f) => {
    if (!istPdf(f)) return Promise.resolve(1);
    if (!seitenZahl.has(f.id)) seitenZahl.set(f.id, pdfSeiten(f.blob).catch(() => 1));
    return seitenZahl.get(f.id);
  };
  const vorab = new Map();
  const vorladen = (j) => {
    const f = dateien[j];
    if (!f || vorab.has(f.id)) return;
    const p = seitenVon(f).then((n) => (n > 1 ? null : planQuelleSicher(f, 1)));
    p.catch(() => {});
    vorab.set(f.id, p);
  };
  let von = 0;
  try {
    for (;;) {
      const f = dateien[i];
      const blaettern = dateien.length > 1 ? { nr: i + 1, anzahl: dateien.length, von, nurPfeile: nurPfeile(f) } : null;
      const stand = staende.get(f.id) || null;
      vorladen(i);
      const q = await vorab.get(f.id).catch(() => null);
      vorab.delete(f.id); // jede Ansicht bekommt ihr Bild frisch (wird beim Schließen freigegeben)
      if (dateien.length > 1) { vorladen(i + 1); vorladen(i - 1); }
      let r;
      if ((await seitenVon(f)) > 1) {
        r = await pdfSeitenAnsicht(f, { hinweis: 'Mit zwei Fingern zoomen.', blaettern, stand });
      } else {
        r = await planSeiteAnsehen(f, 1, blaettern, stand, q);
      }
      if (!r?.blaettern) break;
      if (r.stand) staende.set(f.id, r.stand);
      von = r.blaettern;
      i = Math.min(dateien.length - 1, Math.max(0, i + r.blaettern));
    }
  } finally {
    vorab.forEach((p) => p.then((q) => q?.schliessen()).catch(() => {}));
    grund?.remove();
  }
}

// Aus einer Liste von Anhängen die, die sich in der Galerie zeigen lassen (Fotos, Bilder, PDFs)
const galerieTauglich = (liste) => (liste || []).filter((f) => planTauglich(f) && f.blob?.size);

async function planSeiteAnsehen(f, seite, blaettern = null, stand = null, fertig = null) {
  let q = fertig;
  try {
    q ||= await planQuelleSicher(f, seite);
  } catch (err) {
    toast(planFehlerText(err), 5000);
    return;
  }
  try {
    return await openMarkup(q.blob, { mitFormen: true, nurAnsehen: true, kachel: q.kachel, titel: f.name.replace(/\.[^.]+$/, ''), blaettern, stand });
  } finally {
    q.schliessen();
  }
}

const PLAN_LOESCHEN_KEY = 'tagesberichte.planLoeschen';
function planLoeschenMerken(pfad) {
  try {
    const l = JSON.parse(localStorage.getItem(PLAN_LOESCHEN_KEY) || '[]');
    if (!l.includes(pfad)) l.push(pfad);
    localStorage.setItem(PLAN_LOESCHEN_KEY, JSON.stringify(l));
  } catch {
    // ohne Merkliste bleibt die Datei im Repo liegen
  }
}

// Auswahl im Bericht: gespeicherte Baustelle antippen oder neue anlegen.
// Art der Arbeit: Mehrfachauswahl (Gerüstbau, Putz, …) und ein Freitext
function gewerkeHtml(x, id) {
  const an = new Set(x.gewerke || []);
  return `<div class="gewerke" id="${id}">
    <div class="chips">${GEWERKE.map((g) => `<button type="button" class="chip" data-gw="${g}" aria-pressed="${an.has(g)}">${g}</button>`).join('')}</div>
    <input type="text" class="gw-frei" value="${esc(x.gewerkFrei || '')}" placeholder="Andere Arbeit (Freitext)" autocomplete="off">
  </div>`;
}

function gewerkeBinden(x, box, onChange) {
  if (!box) return;
  $$('.chip', box).forEach((c) => {
    c.onclick = () => {
      const set = new Set(x.gewerke || []);
      if (set.has(c.dataset.gw)) set.delete(c.dataset.gw);
      else set.add(c.dataset.gw);
      x.gewerke = GEWERKE.filter((g) => set.has(g));
      c.setAttribute('aria-pressed', set.has(c.dataset.gw));
      onChange();
    };
  });
  $('.gw-frei', box).oninput = (ev) => { x.gewerkFrei = ev.target.value; onChange(); };
}

async function openSitePicker(currentId, onSelect, currentFrei = '') {
  const sites = (await db.allSites()).filter((s) => !s.archived || s.id === currentId);
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `
    <div class="sheet" role="dialog" aria-label="Baustelle auswählen">
      <div class="sheet-grip"></div>
      <button type="button" class="sheet-zurueck" aria-label="Zurück">${ICON.back}</button>
      <h2>Baustelle auswählen</h2>
      ${sites.length ? `${sites.length > 6 ? `<label class="search">${ICON.search}<input id="sheet-search" type="search" placeholder="Baustelle suchen …" autocomplete="off"></label>` : ''}
        <div class="pick-list">${sites.map((s) => `<button type="button" class="pick ${s.id === currentId ? 'current' : ''}" data-id="${s.id}">
          ${ICON.pin}<span><b>${esc(s.name)}</b>${s.adresse ? `<small>${esc(s.adresse)}</small>` : ''}</span></button>`).join('')}</div>`
        : '<p class="hint" style="text-align:center;margin:4px 0 0">Noch keine Baustellen gespeichert.</p>'}
      <div class="sheet-or"><span>oder</span></div>
      <div class="frei-site">
        <label class="field"><span>Nur hier eintragen, ohne zu speichern</span>
          <input type="text" id="sheet-frei" value="${esc(currentFrei)}" placeholder="z. B. Kleine Reparatur Müller" autocomplete="off"></label>
        <button type="button" class="btn soft" id="sheet-frei-ok">Übernehmen</button>
      </div>
      <div class="site-vorschlag" id="frei-vorschlag" hidden></div>
      <p class="hint" style="margin:-6px 0 4px">Für kleine Baustellen: erscheint nur hier, nicht in der Baustellen-Liste.</p>
      <div class="sheet-or"><span>oder</span></div>
      <button class="btn ghost block" id="sheet-new">${ICON.plus} Neue Baustelle erstellen</button>
      <form id="sheet-form" class="section" hidden onsubmit="return false">
        <h2>Neue Baustelle</h2>
        ${siteFields(newSite())}
        <div class="site-vorschlag" id="neu-vorschlag" hidden></div>
        <div class="attach-actions" style="margin-top:4px">
          <button type="button" class="btn ghost" id="sheet-cancel">Abbrechen</button>
          <button type="button" class="btn primary" id="sheet-save">Speichern</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
  const close = () => {
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 200);
  };
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  $('.sheet-zurueck', sheet).onclick = close;
  $$('.pick', sheet).forEach((b) => {
    b.onclick = () => {
      close();
      onSelect(sites.find((s) => s.id === b.dataset.id));
    };
  });
  const frei = $('#sheet-frei', sheet);
  const freiOk = () => {
    const name = frei.value.trim();
    if (!name) { toast('Bitte einen Namen für die Baustelle eingeben.'); frei.focus(); return; }
    close();
    onSelect({ id: null, name, adresse: '', frei: true });
  };
  // Beim Tippen gespeicherte Baustellen vorschlagen; Antippen übernimmt die gespeicherte.
  const waehle = (site) => { close(); onSelect(site); };
  baustellenVorschlag(frei, $('#frei-vorschlag', sheet), sites, waehle);
  baustellenVorschlag($('#sheet-form [name=name]', sheet), $('#neu-vorschlag', sheet), sites, waehle);
  $('#sheet-frei-ok', sheet).onclick = freiOk;
  frei.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); freiOk(); } };
  const search = $('#sheet-search', sheet);
  if (search) search.oninput = () => {
    const q = suchText(search.value).trim();
    $$('.sheet > .pick-list .pick', sheet).forEach((b) => { b.hidden = q && !suchText(b.textContent).includes(q); });
  };
  $('#sheet-new', sheet).onclick = () => {
    $('#sheet-new', sheet).hidden = true;
    $('#sheet-form', sheet).hidden = false;
    $('#sheet-form', sheet).scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('[name=name]', sheet).focus();
  };
  $('#sheet-cancel', sheet).onclick = () => {
    $('#sheet-form', sheet).hidden = true;
    $('#sheet-new', sheet).hidden = false;
  };
  $('#sheet-save', sheet).onclick = async () => {
    const site = readSiteFields($('#sheet-form', sheet), newSite());
    if (!site.name) {
      toast('Bitte einen Namen für die Baustelle eingeben.');
      return;
    }
    await db.putSite(site);
    close();
    onSelect(site);
  };
}

// Für die Suche: klein, ohne Akzente (ș → s, é → e), ß → ss.
const suchText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLowerCase();

// Treffer unter gespeicherten Baustellen für einen getippten Text: jedes getippte Wort muss im
// Namen oder in der Adresse vorkommen. Namen, die mit dem Text beginnen, kommen zuerst.
function baustellenTreffer(text, sites, max = 5) {
  const q = suchText(text).trim();
  if (!q) return [];
  const woerter = q.split(/\s+/);
  return sites
    .map((s) => ({ s, name: suchText(s.name), alles: suchText(`${s.name} ${s.adresse || ''}`) }))
    .filter((x) => woerter.every((w) => x.alles.includes(w)))
    .sort((a, b) => (b.name.startsWith(q) - a.name.startsWith(q)) || (b.name.includes(q) - a.name.includes(q))
      || a.s.name.localeCompare(b.s.name, 'de'))
    .slice(0, max)
    .map((x) => x.s);
}

function baustellenVorschlag(input, box, sites, onPick) {
  if (!input || !box || !sites.length) return;
  const zeigen = () => {
    const treffer = baustellenTreffer(input.value, sites);
    box.hidden = !treffer.length;
    box.innerHTML = treffer.length ? `<p class="hint">Gespeicherte Baustelle nehmen:</p>
      <div class="pick-list">${treffer.map((s) => `<button type="button" class="pick" data-id="${esc(s.id)}">
        ${ICON.pin}<span><b>${esc(s.name)}</b>${s.adresse ? `<small>${esc(s.adresse)}</small>` : ''}</span></button>`).join('')}</div>` : '';
    $$('.pick', box).forEach((b) => { b.onclick = () => onPick(sites.find((s) => s.id === b.dataset.id)); });
  };
  input.addEventListener('input', zeigen);
  zeigen();
}

// ---------- Personal ----------

function personFields(p) {
  const gewerk = gewerkVon(p);
  const schultag = p.schultag ?? '';
  return `
    <label class="field"><span>Name *</span><input type="text" name="name" value="${esc(p.name)}" placeholder="Vor- und Nachname" autocapitalize="words"></label>
    <div class="field"><span>Kategorie</span>
      <input type="hidden" name="kategorie" value="${esc(kategorieOf(p))}">
      <div class="chips kat-chips">${KATEGORIEN.map((k) => `<button type="button" class="chip" data-kat="${k}" aria-pressed="${kategorieOf(p) === k}">${k}</button>`).join('')}</div>
    </div>
    <div class="field"><span>Gewerk</span>
      <input type="hidden" name="gewerk" value="${esc(gewerk)}">
      <div class="chips wahl-chips">${['', ...GEWERKE].map((g) => `<button type="button" class="chip" data-wert="${g}" aria-pressed="${gewerk === g}">${g || 'Ohne'}</button>`).join('')}</div>
    </div>
    ${isAdmin() ? `<div class="toggle"><span><b>Kolonnenführer</b><small>Darf alle Berichte und die zusammengefügten Tagesberichte lesen</small></span>
      <label class="switch"><input type="checkbox" class="p-kf" ${p.kolonnenfuehrer ? 'checked' : ''}><i></i></label></div>` : ''}
    <div class="field schultag-feld" ${kategorieOf(p) === 'Lehrling' ? '' : 'hidden'}><span>Berufsschultag</span>
      <input type="hidden" name="schultag" value="${esc(String(schultag))}">
      <div class="chips wahl-chips">${['', 0, 1, 2, 3, 4].map((t) => `<button type="button" class="chip" data-wert="${t}" aria-pressed="${String(schultag) === String(t)}">${t === '' ? 'Keiner' : TAGE_KURZ[t]}</button>`).join('')}</div>
    </div>`;
}

function bindKategorie(root) {
  $$('.kat-chips .chip', root).forEach((chip) => {
    chip.onclick = () => {
      const box = chip.closest('.field');
      $('[name=kategorie]', box).value = chip.dataset.kat;
      $$('.chip', box).forEach((c) => c.setAttribute('aria-pressed', c === chip));
      const st = $('.schultag-feld', box.parentElement);
      if (st) st.hidden = chip.dataset.kat !== 'Lehrling';
    };
  });
  // Gewerk und Berufsschultag (für den Baustellen-Zeitplan)
  $$('.wahl-chips .chip', root).forEach((chip) => {
    chip.onclick = () => {
      const box = chip.closest('.field');
      $('input[type=hidden]', box).value = chip.dataset.wert;
      $$('.chip', box).forEach((c) => c.setAttribute('aria-pressed', c === chip));
    };
  });
}

// Felder für den Zeitplan auch bei Personen, die vor 1.61.0 angelegt wurden
// Gibt es die Person schon (gleiche Namensteile, auch vertauscht wie „Max Muster“ / „Muster Max“)?
async function gleichePerson(name, eigeneId) {
  return (await db.allPeople()).find((x) => x.id !== eigeneId && gehoertZu({ name: x.name }, { name }));
}
const trotzdemNeu = (x) => confirm(`„${x.name}“ gibt es schon. Trotzdem als neue Person anlegen?`);

const mitPlanFeldern = (p) => Object.assign(p, { gewerk: p.gewerk || '', schultag: p.schultag ?? '' });

// Unterschrift mit dem Finger auf einer Zeichenfläche.
function openSignature(name, onDone, titel = 'Unterschrift Bauherr') {
  const { sheet, close } = openSheet(`
    <h2>${esc(titel)}</h2>
    <label class="field"><span>Name</span><input type="text" id="sign-name" value="${esc(name)}" placeholder="Vor- und Nachname"></label>
    <div class="sign-pad"><canvas id="sign-canvas"></canvas><span class="sign-line">Hier unterschreiben</span></div>
    <div class="row three sign-actions">
      <button type="button" class="btn ghost" id="sign-cancel">Abbrechen</button>
      <button type="button" class="btn ghost" id="sign-clear">Löschen</button>
      <button type="button" class="btn primary" id="sign-ok">Übernehmen</button>
    </div>`);
  const canvas = $('#sign-canvas', sheet);
  const pad = canvas.parentElement;
  const FARBE = '#111';
  const STRICH = 2.4;
  // Striche als Punktlisten in einem festen Bezugsmaß (Größe der Fläche beim ersten Zeichnen).
  // So lässt sich die Unterschrift nach dem Drehen des Handys neu und an der richtigen Stelle zeichnen.
  const striche = [];
  let bezug = null; // { w, h }
  let ctx;
  let groesse = { w: 0, h: 0 };
  // Umrechnung Bildschirm (CSS-Pixel in der Fläche) <-> Bezugsmaß: gleichmäßig skaliert und mittig.
  const abbildung = () => {
    if (!bezug) return { s: 1, ox: 0, oy: 0 };
    const s = Math.min(groesse.w / bezug.w, groesse.h / bezug.h) || 1;
    return { s, ox: (groesse.w - bezug.w * s) / 2, oy: (groesse.h - bezug.h * s) / 2 };
  };
  const zeichneStrich = (pkte) => {
    const { s, ox, oy } = abbildung();
    const xy = (p) => [ox + p[0] * s, oy + p[1] * s];
    if (pkte.length === 1) {
      const [x, y] = xy(pkte[0]);
      ctx.beginPath();
      ctx.arc(x, y, STRICH / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(...xy(pkte[0]));
    for (let i = 1; i < pkte.length; i++) ctx.lineTo(...xy(pkte[i]));
    ctx.stroke();
  };
  // Zeichenfläche an die aktuelle Größe anpassen (auch nach dem Drehen) und alles neu zeichnen.
  const setup = () => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = window.devicePixelRatio || 1;
    groesse = { w: rect.width, h: rect.height };
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = STRICH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = FARBE;
    ctx.fillStyle = FARBE;
    striche.forEach(zeichneStrich);
  };
  requestAnimationFrame(setup);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => setup()) : null;
  if (ro) ro.observe(pad);
  const beiDrehen = () => setTimeout(setup, 250);
  window.addEventListener('resize', setup);
  window.addEventListener('orientationchange', beiDrehen);
  const aufraeumen = () => {
    ro?.disconnect();
    window.removeEventListener('resize', setup);
    window.removeEventListener('orientationchange', beiDrehen);
  };
  let aktuell = null;
  // Fingerposition ins Bezugsmaß umrechnen; die Lage der Fläche wird bei jeder Bewegung neu gemessen.
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    if (Math.abs(r.width - groesse.w) > 0.5 || Math.abs(r.height - groesse.h) > 0.5) setup();
    if (!bezug) bezug = { w: r.width, h: r.height };
    const { s, ox, oy } = abbildung();
    return [(e.clientX - r.left - ox) / s, (e.clientY - r.top - oy) / s];
  };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    aktuell = [pos(e)];
    striche.push(aktuell);
    zeichneStrich(aktuell);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!aktuell) return;
    e.preventDefault();
    const p = pos(e);
    aktuell.push(p);
    zeichneStrich(aktuell.slice(-2));
  });
  const end = () => { aktuell = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const schliessen = () => { aufraeumen(); close(); };
  $('#sign-cancel', sheet).onclick = schliessen;
  $('.sheet-zurueck', sheet).onclick = schliessen;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) aufraeumen(); });
  $('#sign-clear', sheet).onclick = () => { striche.length = 0; bezug = null; setup(); };
  $('#sign-ok', sheet).onclick = () => {
    if (!striche.length) { toast('Bitte zuerst unterschreiben.'); return; }
    // Nur den beschriebenen Bereich (mit Rand) speichern, unabhängig von Hoch- oder Querformat,
    // auf weißem Grund, damit die Unterschrift auch im dunklen Modus lesbar ist.
    const alle = striche.flat();
    const xs = alle.map((p) => p[0]);
    const ys = alle.map((p) => p[1]);
    const rand = 16;
    const x0 = Math.min(...xs) - rand;
    const y0 = Math.min(...ys) - rand;
    const bw = Math.max(...xs) - x0 + rand;
    const bh = Math.max(...ys) - y0 + rand;
    const k = 3; // Auflösung des gespeicherten Bildes
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(bw * k));
    out.height = Math.max(1, Math.round(bh * k));
    const o = out.getContext('2d');
    o.fillStyle = '#fff';
    o.fillRect(0, 0, out.width, out.height);
    o.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    o.lineWidth = STRICH;
    o.lineCap = 'round';
    o.lineJoin = 'round';
    o.strokeStyle = FARBE;
    o.fillStyle = FARBE;
    for (const pkte of striche) {
      o.beginPath();
      if (pkte.length === 1) { o.arc(pkte[0][0], pkte[0][1], STRICH / 2, 0, Math.PI * 2); o.fill(); continue; }
      o.moveTo(...pkte[0]);
      for (let i = 1; i < pkte.length; i++) o.lineTo(...pkte[i]);
      o.stroke();
    }
    onDone({ name: $('#sign-name', sheet).value.trim(), dataUrl: out.toDataURL('image/png'), zeit: Date.now() });
    schliessen();
  };
}


function openSheet(html) {
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `<div class="sheet" role="dialog"><div class="sheet-grip"></div><button type="button" class="sheet-zurueck" aria-label="Zurück">${ICON.back}</button>${html}</div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
  const close = () => {
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 200);
  };
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  $('.sheet-zurueck', sheet).onclick = close;
  return { sheet, close };
}

// Mehrere Personen auswählen; Personen, die schon im Bericht sind, werden nicht angeboten.
async function openPeoplePicker(takenIds, onDone) {
  let people = sortCrew((await db.allPeople()).filter((p) => !p.archived && !takenIds.includes(p.id)));
  const chosen = new Set();
  const { sheet, close } = openSheet(`
    <h2>Personal auswählen</h2>
    <div class="pick-list" id="people-list"></div>
    <div class="sheet-or"><span>oder</span></div>
    <button class="btn ghost block" id="person-new">${ICON.plus} Neue Person anlegen</button>
    <form id="person-form" class="section" hidden onsubmit="return false">
      <h2>Neue Person</h2>
      ${personFields(newPerson())}
      <div class="attach-actions">
        <button type="button" class="btn ghost" id="person-cancel">Abbrechen</button>
        <button type="button" class="btn primary" id="person-save">Speichern</button>
      </div>
    </form>
    <button class="btn primary block" id="people-done" style="margin-top:16px"></button>`);
  const draw = () => {
    $('#people-list', sheet).innerHTML = people.length
      ? people.map((p) => `<button type="button" class="pick check" data-id="${p.id}" aria-pressed="${chosen.has(p.id)}">
          <i class="box"></i><span><b>${esc(p.name)}</b><small>${esc(kategorieOf(p))}</small></span></button>`).join('')
      : `<p class="hint" style="text-align:center;margin:4px 0 0">${takenIds.length ? 'Alle gespeicherten Personen sind schon im Bericht.' : 'Noch kein Personal gespeichert.'}</p>`;
    $$('.pick', sheet).forEach((b) => {
      b.onclick = () => {
        if (chosen.has(b.dataset.id)) chosen.delete(b.dataset.id);
        else chosen.add(b.dataset.id);
        b.setAttribute('aria-pressed', chosen.has(b.dataset.id));
        drawDone();
      };
    });
    drawDone();
  };
  const drawDone = () => {
    const btn = $('#people-done', sheet);
    btn.textContent = chosen.size ? `${chosen.size} ${chosen.size === 1 ? 'Person' : 'Personen'} übernehmen` : 'Fertig';
  };
  bindKategorie(sheet);
  $('#person-new', sheet).onclick = () => {
    $('#person-new', sheet).hidden = true;
    $('#person-form', sheet).hidden = false;
    $('#person-form', sheet).scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('[name=name]', sheet).focus();
  };
  const resetForm = () => {
    $('#person-form', sheet).hidden = true;
    $('#person-new', sheet).hidden = false;
    $('#person-form [name=name]', sheet).value = '';
  };
  $('#person-cancel', sheet).onclick = resetForm;
  $('#person-save', sheet).onclick = async () => {
    const person = readSiteFields($('#person-form', sheet), mitPlanFeldern(newPerson()));
    const kf = $('#person-form .p-kf', sheet);
    if (kf?.checked) person.kolonnenfuehrer = true;
    if (!person.name) {
      toast('Bitte einen Namen eingeben.');
      return;
    }
    const gleich = await gleichePerson(person.name);
    if (gleich && !trotzdemNeu(gleich)) {
      // statt eines zweiten Eintrags die vorhandene Person nehmen
      if (!takenIds.includes(gleich.id)) {
        if (!people.some((x) => x.id === gleich.id)) people = sortCrew([...people, gleich]);
        chosen.add(gleich.id);
        toast(`„${gleich.name}“ ausgewählt.`);
      }
      resetForm();
      draw();
      return;
    }
    await db.putPerson(person);
    people = sortCrew([...people, person]);
    chosen.add(person.id);
    resetForm();
    draw();
  };
  $('#people-done', sheet).onclick = () => {
    close();
    const selected = people.filter((p) => chosen.has(p.id));
    if (selected.length) onDone(selected);
  };
  draw();
}

// Handbuch (handbuch.md, auf Deutsch); funktioniert auch offline aus dem Cache
async function renderHandbuch() {
  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small">Handbuch</h1>`;
  $('#back').onclick = () => (location.hash = '#/einstellungen');
  view.innerHTML = '<p class="hint">Wird geladen …</p>';
  try {
    const html = (await handbuchLaden()).replace(/^<h2>.*?<\/h2>\n?/, '');
    if (location.hash !== '#/handbuch') return;
    view.innerHTML = `<article class="handbuch section" data-roh>${html}</article>`;
  } catch (err) {
    view.innerHTML = `<p class="hint">Das Handbuch lässt sich gerade nicht laden (${esc(err.message)}). Bitte mit Netz noch einmal öffnen.</p>`;
  }
}

// Mindmap aller Funktionen (mindmap.js, auf Deutsch wie das Handbuch)
function renderMindmap() {
  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small">Mindmap</h1>`;
  $('#back').onclick = () => (location.hash = '#/einstellungen');
  mindmapZeigen(view, APP_VERSION);
  window.scrollTo(0, 0);
}

async function renderPeople() {
  appbar.innerHTML = `
    <button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small">Personal</h1>`;
  $('#back').onclick = () => (location.hash = '#/einstellungen');
  const people = await db.allPeople();
  view.innerHTML = `
    <button class="btn soft block" id="add-person" style="margin:6px 0 14px">${ICON.plus} Neue Person</button>
    ${people.length ? `<div class="card-list">${people.map((p) => `<button type="button" class="scard person ${p.archived ? 'archived' : ''}" data-id="${p.id}">
        <div class="sicon avatar">${esc(p.name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</div>
        <div class="body"><div class="title">${esc(p.name)}</div><div class="meta">${esc(kategorieOf(p))}${gewerkVon(p) ? ` · ${esc(gewerkVon(p))}` : ''}${p.archived ? ' · Ausgeschieden' : ''}</div></div>
        ${ICON.chevron}</button>`).join('')}</div>`
      : '<div class="empty"><h2>Noch kein Personal</h2><p>Lege deine Leute einmal an. Im Bericht wählst du sie dann nur noch aus.</p></div>'}`;
  const edit = (person, isNew) => {
    const { sheet, close } = openSheet(`
      <h2>${isNew ? 'Neue Person' : 'Person bearbeiten'}</h2>
      <form class="section" id="pf" onsubmit="return false">
        ${personFields(person)}
        ${isNew ? '' : `<div class="toggle"><span><b>Ausgeschieden</b><small>Wird im Bericht nicht mehr angeboten</small></span>
          <label class="switch"><input type="checkbox" id="p-archived" ${person.archived ? 'checked' : ''}><i></i></label></div>`}
      </form>
      <div class="attach-actions">
        <button type="button" class="btn ghost" id="pf-cancel">Abbrechen</button>
        <button type="button" class="btn primary" id="pf-save">Speichern</button>
      </div>
      ${isNew || !isAdmin() ? '' : `<button type="button" class="btn danger del" id="pf-delete" style="margin-top:12px">${ICON.trash} Person löschen</button>`}`);
    bindKategorie(sheet);
    $('#pf-cancel', sheet).onclick = close;
    $('#pf-save', sheet).onclick = async () => {
      readSiteFields($('#pf', sheet), mitPlanFeldern(person));
      if (person.kategorie !== 'Lehrling') person.schultag = '';
      const kf = $('#pf .p-kf', sheet);
      if (kf) person.kolonnenfuehrer = kf.checked;
      if (!person.name) {
        toast('Bitte einen Namen eingeben.');
        return;
      }
      const gleich = await gleichePerson(person.name, person.id);
      if (gleich && !trotzdemNeu(gleich)) return;
      const box = $('#p-archived', sheet);
      if (box) person.archived = box.checked ? 1 : 0;
      await db.putPerson(person);
      close();
      renderPeople();
    };
    const del = $('#pf-delete', sheet);
    if (del) del.onclick = async () => {
      if (!confirm(`${person.name} löschen? Bestehende Berichte behalten den Namen.`)) return;
      await db.deletePerson(person.id);
      close();
      renderPeople();
    };
  };
  $('#add-person').onclick = () => edit(newPerson(), true);
  $$('.scard.person').forEach((b) => { b.onclick = () => edit(people.find((p) => p.id === b.dataset.id), false); });
}

// Baustellen aus früheren Berichten einmalig übernehmen.
async function migrateSites() {
  if (localStorage.getItem('tagesberichte.sitesMigrated')) return;
  const sites = await db.allSites();
  const byName = new Map(sites.map((s) => [s.name.toLowerCase(), s]));
  for (const r of await db.allReports()) {
    if (r.baustelleId || !r.baustelle) continue;
    let site = byName.get(r.baustelle.toLowerCase());
    if (!site) {
      site = newSite({ name: r.baustelle, auftrag: r.auftrag || '', lastUsed: r.createdAt });
      byName.set(site.name.toLowerCase(), site);
      await db.putSite(site);
    }
    r.baustelleId = site.id;
    await db.putReport(r);
  }
  localStorage.setItem('tagesberichte.sitesMigrated', '1');
}

// ---------- Zusammenfassung ----------
// Mehrere Berichte (Baustelle, Zeitraum, Art) in einem PDF mit Übersicht, Stunden und Material.

function monatsGrenzen(delta) {
  const d = new Date();
  const a = new Date(d.getFullYear(), d.getMonth() + delta, 1);
  const b = new Date(d.getFullYear(), d.getMonth() + delta + 1, 0);
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return [iso(a), iso(b)];
}

// Gespeicherte Baustelle per ID, frei eingetragene per Name
const siteKey = (r) => r.baustelleId || (r.baustelle ? `frei:${r.baustelle.trim().toLowerCase()}` : '');

async function openZusammenfassung(preset = {}) {
  const reports = mitAdminTagen(await db.allReports()).filter((r) => r.art !== 'aufmass' && r.art !== 'bedenken').map(fuerAdmin);
  if (!reports.length) { toast('Es gibt noch keine Berichte.'); return; }
  const sites = await db.allSites();
  const f = { baustelleId: preset.baustelleId || '', art: preset.art || '', abr: '', von: '', bis: '', gesamt: true };
  const abrPasst = (r) => !f.abr || (f.abr === 'ab') === istAbgerechnet(r.id);
  // „Gesamter Zeitraum“ = erster bis letzter Bericht der gewählten Baustelle/Art
  const gesamt = () => {
    const d = reports.filter((r) => (!f.baustelleId || siteKey(r) === f.baustelleId) && (!f.art || (r.art || 'tagesbericht') === f.art) && abrPasst(r)).map((r) => r.datum).sort();
    if (d.length) { f.von = d[0]; f.bis = d[d.length - 1]; }
  };
  gesamt();
  const siteName = (id) => sites.find((x) => x.id === id)?.name || reports.find((r) => siteKey(r) === id)?.baustelle || '';
  const siteIds = [...new Set(reports.map(siteKey).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'de'));
  const { sheet, close } = openSheet(`
    <h2>Zusammenfassung als PDF</h2>
    <label class="field"><span>Baustelle</span><select id="z-site">
      <option value="">Alle Baustellen</option>
      ${siteIds.map((id) => `<option value="${esc(id)}" ${id === f.baustelleId ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('')}
    </select></label>
    <div class="field"><span>Art</span><div class="seg three" id="z-art">
      <button type="button" role="radio" data-art="" aria-checked="${!f.art}">Alle</button>
      <button type="button" role="radio" data-art="tagesbericht" aria-checked="${f.art === 'tagesbericht'}">Tagesberichte</button>
      <button type="button" role="radio" data-art="rapport" aria-checked="${f.art === 'rapport'}">Rapporte</button></div></div>
    ${isAdmin() ? `<div class="field"><span>Abrechnung</span><div class="seg three" id="z-abr">
      <button type="button" role="radio" data-abr="" aria-checked="true">Alle</button>
      <button type="button" role="radio" data-abr="offen" aria-checked="false">Offen</button>
      <button type="button" role="radio" data-abr="ab" aria-checked="false">Abgerechnet</button></div></div>` : ''}
    <div class="field"><span>Zeitraum</span><div class="chips" id="z-quick">
      <button type="button" class="chip" data-q="alle">Gesamter Zeitraum</button>
      <button type="button" class="chip" data-q="0">Dieser Monat</button>
      <button type="button" class="chip" data-q="-1">Letzter Monat</button></div></div>
    <div class="row">
      <label class="field"><span>Von</span><input type="date" id="z-von" value="${f.von}"></label>
      <label class="field"><span>Bis</span><input type="date" id="z-bis" value="${f.bis}"></label>
    </div>
    <div class="crew-sum" id="z-info"></div>
    <button type="button" class="btn primary block" id="z-ok">${ICON.share} PDF erstellen</button>
    <button type="button" class="btn soft block" id="z-mat" style="margin-top:10px">${ICON.doc} Materialliste</button>
    <p class="hint" style="text-align:center">Enthält die Berichte, die auf diesem Handy gespeichert sind.</p>`);

  $('#z-mat', sheet).onclick = () => { close(); openMaterialliste({ baustelleId: f.baustelleId, von: f.gesamt ? '' : f.von, bis: f.gesamt ? '' : f.bis }); };
  const auswahl = () => reports.filter((r) => (!f.baustelleId || siteKey(r) === f.baustelleId)
    && (!f.art || (r.art || 'tagesbericht') === f.art) && abrPasst(r) && r.datum >= f.von && r.datum <= f.bis);
  const draw = () => {
    if (f.gesamt) gesamt();
    $('#z-von', sheet).value = f.von;
    $('#z-bis', sheet).value = f.bis;
    $$('#z-quick .chip', sheet).forEach((c) => c.setAttribute('aria-pressed', c.dataset.q === 'alle' ? f.gesamt : !f.gesamt && monatsGrenzen(Number(c.dataset.q)).join() === `${f.von},${f.bis}`));
    const l = auswahl();
    const h = l.reduce((s, r) => s + (workedHours(r) || 0), 0);
    const rp = l.filter((r) => r.art !== 'rapport').reduce((s, r) => s + (rapportStunden(r) || 0), 0);
    $('#z-info', sheet).innerHTML = l.length
      ? `${rp ? `<div class="kv rp-teil"><span>davon normale Stunden</span><b>${formatHours(h - rp)}</b></div><div class="kv rp-teil rapport"><span>davon Rapport aus Tagesberichten</span><b>${formatHours(rp)}</b></div>` : ''}
        <div class="kv total" style="border:0;margin:0;padding-top:4px"><span>${l.length} ${l.length === 1 ? 'Bericht' : 'Berichte'}</span><b>${formatHours(h)}</b></div>`
      : '<div class="kv"><span>Keine Berichte in dieser Auswahl.</span></div>';
    $('#z-ok', sheet).disabled = !l.length;
  };
  $('#z-site', sheet).onchange = (e) => { f.baustelleId = e.target.value; draw(); };
  $$('#z-art button', sheet).forEach((b) => {
    b.onclick = () => {
      f.art = b.dataset.art;
      $$('#z-art button', sheet).forEach((x) => x.setAttribute('aria-checked', x === b));
      draw();
    };
  });
  $$('#z-quick .chip', sheet).forEach((c) => {
    c.onclick = () => {
      f.gesamt = c.dataset.q === 'alle';
      if (!f.gesamt) [f.von, f.bis] = monatsGrenzen(Number(c.dataset.q));
      draw();
    };
  });
  $$('#z-abr button', sheet).forEach((b) => {
    b.onclick = () => {
      f.abr = b.dataset.abr;
      $$('#z-abr button', sheet).forEach((x) => x.setAttribute('aria-checked', x === b));
      draw();
    };
  });
  $('#z-von', sheet).onchange = (e) => { f.gesamt = false; f.von = e.target.value; draw(); };
  $('#z-bis', sheet).onchange = (e) => { f.gesamt = false; f.bis = e.target.value; draw(); };
  draw();

  $('#z-ok', sheet).onclick = async () => {
    const l = auswahl();
    if (!l.length) return;
    const btn = $('#z-ok', sheet);
    btn.disabled = true;
    btn.textContent = 'PDF wird erstellt …';
    const artTitel = f.art === 'rapport' ? 'Rapporte' : f.art === 'tagesbericht' ? 'Tagesberichte' : 'Berichte';
    const titel = f.baustelleId ? siteName(f.baustelleId) : f.art ? `Alle Baustellen (${artTitel})` : 'Alle Baustellen';
    let file;
    try {
      const items = [];
      for (const r of l) items.push({ r, files: await db.filesFor(r.id) });
      const blob = await buildSammelPdf({ titel: f.baustelleId && f.art ? `${titel} (${artTitel})` : titel, von: f.von, bis: f.bis, items, author: settings.author });
      file = new File([blob], sammelPdfName(titel, f.von, f.bis), { type: 'application/pdf' });
    } catch (err) {
      toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
      btn.disabled = false;
      btn.innerHTML = `${ICON.share} PDF erstellen`;
      return;
    }
    close();
    const rapporte = isAdmin() ? l.filter((r) => r.art === 'rapport').map((r) => r.id) : [];
    await sharePdfFile(file, `Zusammenfassung ${titel}`, [], { abrechnen: rapporte });
  };
}

// ---------- Materialliste ----------
// Verbautes und verbrauchtes Material aus den Rapporten einer Baustelle: Summe je Material
// (verbrauch.js liest das Freitextfeld „Material und Geräte“), als PDF und Excel.

async function openMaterialliste(preset = {}) {
  const reports = (await db.allReports()).filter((r) => r.art === 'rapport').map(fuerAdmin);
  if (!reports.length) { toast('Es gibt noch keine Rapporte.'); return; }
  const sites = await db.allSites();
  const f = { baustelleId: preset.baustelleId || '', von: preset.von || '', bis: preset.bis || '', gesamt: !preset.von };
  const gesamt = () => {
    const d = reports.filter((r) => !f.baustelleId || siteKey(r) === f.baustelleId).map((r) => r.datum).sort();
    if (d.length) { f.von = d[0]; f.bis = d[d.length - 1]; }
  };
  if (f.gesamt) gesamt();
  const siteName = (id) => sites.find((x) => x.id === id)?.name || reports.find((r) => siteKey(r) === id)?.baustelle || '';
  const siteIds = [...new Set(reports.map(siteKey).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'de'));
  if (f.baustelleId && !siteIds.includes(f.baustelleId)) f.baustelleId = '';
  const { sheet, close } = openSheet(`
    <h2>Materialliste</h2>
    <label class="field"><span>Baustelle</span><select id="m-site">
      <option value="">Alle Baustellen</option>
      ${siteIds.map((id) => `<option value="${esc(id)}" ${id === f.baustelleId ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('')}
    </select></label>
    <div class="field"><span>Zeitraum</span><div class="chips" id="m-quick">
      <button type="button" class="chip" data-q="alle">Gesamter Zeitraum</button>
      <button type="button" class="chip" data-q="0">Dieser Monat</button>
      <button type="button" class="chip" data-q="-1">Letzter Monat</button></div></div>
    <div class="row">
      <label class="field"><span>Von</span><input type="date" id="m-von" value="${f.von}"></label>
      <label class="field"><span>Bis</span><input type="date" id="m-bis" value="${f.bis}"></label>
    </div>
    <div class="crew-sum" id="m-info"></div>
    <div id="m-liste" class="mat-liste"></div>
    <button type="button" class="btn primary block" id="m-ok">${ICON.share} PDF und Excel erstellen</button>
    <p class="hint" style="text-align:center">Nur Rapporte, die auf diesem Handy gespeichert sind.</p>`);

  const auswahl = () => reports.filter((r) => (!f.baustelleId || siteKey(r) === f.baustelleId) && r.datum >= f.von && r.datum <= f.bis);
  const draw = () => {
    if (f.gesamt) gesamt();
    $('#m-von', sheet).value = f.von;
    $('#m-bis', sheet).value = f.bis;
    $$('#m-quick .chip', sheet).forEach((c) => c.setAttribute('aria-pressed', c.dataset.q === 'alle' ? f.gesamt : !f.gesamt && monatsGrenzen(Number(c.dataset.q)).join() === `${f.von},${f.bis}`));
    const l = auswahl();
    const liste = materialListe(l);
    $('#m-info', sheet).innerHTML = l.length
      ? `<div class="kv total" style="border:0;margin:0;padding-top:4px"><span><span>${l.length}</span> <span>${l.length === 1 ? 'Rapport' : 'Rapporte'}</span></span><b><span>${liste.summen.length}</span> <span>Materialien</span></b></div>`
      : '<div class="kv"><span>Keine Rapporte in dieser Auswahl.</span></div>';
    let gruppe = null;
    $('#m-liste', sheet).innerHTML = !l.length ? '' : liste.summen.length ? liste.summen.map((s) => {
      const kopf = s.gruppe !== gruppe ? `<div class="mat-gruppe">${esc(s.gruppe)}</div>` : '';
      gruppe = s.gruppe;
      return `${kopf}<div class="kv"><span>${esc(s.name)}</span><b>${esc(mengeText(s.menge, s.einheit))}</b></div>`;
    }).join('') : '<p class="hint">Kein Material mit Menge eingetragen.</p>';
    $('#m-ok', sheet).disabled = !l.length;
  };
  $('#m-site', sheet).onchange = (e) => { f.baustelleId = e.target.value; draw(); };
  $$('#m-quick .chip', sheet).forEach((c) => {
    c.onclick = () => {
      f.gesamt = c.dataset.q === 'alle';
      if (!f.gesamt) [f.von, f.bis] = monatsGrenzen(Number(c.dataset.q));
      draw();
    };
  });
  $('#m-von', sheet).onchange = (e) => { f.gesamt = false; f.von = e.target.value; draw(); };
  $('#m-bis', sheet).onchange = (e) => { f.gesamt = false; f.bis = e.target.value; draw(); };
  draw();

  $('#m-ok', sheet).onclick = async () => {
    const l = auswahl();
    if (!l.length) return;
    const btn = $('#m-ok', sheet);
    btn.disabled = true;
    btn.textContent = 'Materialliste wird erstellt …';
    const titel = f.baustelleId ? siteName(f.baustelleId) : 'Alle Baustellen';
    let pdf;
    let xlsx;
    try {
      const liste = materialListe(l);
      const blob = await buildMaterialPdf({ titel, von: f.von, bis: f.bis, anzahl: l.length, liste, author: settings.author });
      const name = materialPdfName(titel, f.von, f.bis);
      pdf = new File([blob], name, { type: 'application/pdf' });
      xlsx = new File([materialXlsx(liste, titel)], name.replace(/\.pdf$/, '.xlsx'), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    } catch (err) {
      toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
      btn.disabled = false;
      btn.innerHTML = `${ICON.share} PDF und Excel erstellen`;
      return;
    }
    close();
    await sharePdfFile(pdf, `Materialliste ${titel}`, [xlsx]);
  };
}

// ---------- Administrator ----------
// Der Administrator (Tomek) meldet sich auf seinem Handy einmal mit einer PIN an.
// Die PIN liegt nur als Prüfsumme im Repo (stammdaten/admin.json).

function isAdmin() {
  return settings.admin === true;
}

async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function setAdmin(on, via = 'pin') {
  settings = { ...settings, admin: on, adminVia: on ? via : undefined };
  db.saveSettings(settings);
}

// Sync-Einstellungen sind gesperrt, damit niemand aus Versehen etwas verstellt.
// Der Administrator entsperrt mit einem Tippen, alle anderen brauchen die Administrator-PIN.
let syncEntsperrt = false;

async function syncEntsperren() {
  const frei = () => { syncEntsperrt = true; renderSettings(); };
  if (isAdmin()) {
    if (confirm('Sync-Einstellungen entsperren? Falsche Angaben können das Hochladen stoppen.')) frei();
    return;
  }
  let cfg;
  try {
    cfg = await loadAdminConfig(settings);
  } catch (err) {
    toast(`Keine Verbindung: ${err.message}`, 4000);
    return;
  }
  if (!cfg) {
    if (confirm('Sync-Einstellungen entsperren? Falsche Angaben können das Hochladen stoppen.')) frei();
    return;
  }
  const { sheet, close } = openSheet(`
    <h2>Sync-Einstellungen entsperren</h2>
    <p class="hint">Nur mit der Administrator-PIN. Falsche Angaben können das Hochladen stoppen.</p>
    <label class="field"><span>PIN</span><input type="password" inputmode="numeric" autocomplete="off" id="pin1"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="pin-cancel">Abbrechen</button>
      <button type="button" class="btn primary" id="pin-ok">Entsperren</button>
    </div>`);
  setTimeout(() => $('#pin1', sheet)?.focus(), 250);
  $('#pin-cancel', sheet).onclick = close;
  $('#pin-ok', sheet).onclick = async () => {
    if ((await hashPin($('#pin1', sheet).value.trim(), cfg.salt)) !== cfg.pinHash) {
      toast('Falsche PIN.');
      return;
    }
    close();
    frei();
  };
}

async function adminLogin(onDone) {
  if (!isConfigured(settings)) {
    toast('Bitte zuerst den Zugangs-Token eintragen.', 3500);
    return;
  }
  let cfg;
  try {
    cfg = await loadAdminConfig(settings);
  } catch (err) {
    toast(`Keine Verbindung: ${err.message}`, 4000);
    return;
  }
  const isNew = !cfg;
  const { sheet, close } = openSheet(`
    <h2>${isNew ? 'Administrator einrichten' : 'Als Administrator anmelden'}</h2>
    <p class="hint">${isNew
      ? 'Lege eine PIN fest. Nur wer sie kennt, kann Baustellen und Personal löschen und die Stunden aller Mitarbeiter sehen.'
      : 'Gib die Administrator-PIN ein.'}</p>
    <label class="field"><span>PIN</span><input type="password" inputmode="numeric" autocomplete="off" id="pin1" placeholder="mindestens 4 Ziffern"></label>
    ${isNew ? '<label class="field"><span>PIN wiederholen</span><input type="password" inputmode="numeric" autocomplete="off" id="pin2"></label>' : ''}
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="pin-cancel">Abbrechen</button>
      <button type="button" class="btn primary" id="pin-ok">${isNew ? 'PIN festlegen' : 'Anmelden'}</button>
    </div>`);
  setTimeout(() => $('#pin1', sheet)?.focus(), 250);
  $('#pin-cancel', sheet).onclick = close;
  $('#pin-ok', sheet).onclick = async () => {
    const pin = $('#pin1', sheet).value.trim();
    if (pin.length < 4) { toast('Die PIN braucht mindestens 4 Zeichen.'); return; }
    try {
      if (isNew) {
        if (pin !== $('#pin2', sheet).value.trim()) { toast('Die beiden PINs stimmen nicht überein.'); return; }
        const salt = newId();
        await saveAdminConfig(settings, { salt, pinHash: await hashPin(pin, salt), erstellt: new Date().toISOString() });
      } else if ((await hashPin(pin, cfg.salt)) !== cfg.pinHash) {
        toast('Falsche PIN.');
        return;
      }
    } catch (err) {
      toast(err.message, 4000);
      return;
    }
    setAdmin(true);
    close();
    toast('Du bist als Administrator angemeldet.');
    onDone?.();
  };
}

async function changeAdminPin() {
  const { sheet, close } = openSheet(`
    <h2>Neue Administrator-PIN</h2>
    <label class="field"><span>Neue PIN</span><input type="password" inputmode="numeric" autocomplete="off" id="pin1"></label>
    <label class="field"><span>PIN wiederholen</span><input type="password" inputmode="numeric" autocomplete="off" id="pin2"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="pin-cancel">Abbrechen</button>
      <button type="button" class="btn primary" id="pin-ok">Speichern</button>
    </div>`);
  $('#pin-cancel', sheet).onclick = close;
  $('#pin-ok', sheet).onclick = async () => {
    const pin = $('#pin1', sheet).value.trim();
    if (pin.length < 4) { toast('Die PIN braucht mindestens 4 Zeichen.'); return; }
    if (pin !== $('#pin2', sheet).value.trim()) { toast('Die beiden PINs stimmen nicht überein.'); return; }
    try {
      const salt = newId();
      // Freigegebene Admins (admins) bleiben beim PIN-Wechsel erhalten.
      const alt = await loadAdminConfig(settings);
      await saveAdminConfig(settings, { ...(alt || {}), salt, pinHash: await hashPin(pin, salt), erstellt: new Date().toISOString() });
    } catch (err) {
      toast(err.message, 4000);
      return;
    }
    close();
    toast('PIN geändert.');
  };
}

// ---------- Stundennachweis ----------

let stundenMonat = today().slice(0, 7);
const stundenRemoteCache = new Map(); // "JJJJ-MM|Name" -> hochgeladene Einträge
const stundenRemoteLaden = new Set();

function stundenPerson() {
  return settings.stundenPerson?.name ? settings.stundenPerson : null;
}

function initials(name) {
  return esc((name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase());
}

// ---------- Tagesbericht des Tages (ab 1.86.0) ----------
// Ein Tagesbericht ist ein Tag eines Verfassers. Er kann mehrere Baustellen haben; jede Baustelle
// ist intern ein eigener Bericht (art tagesbericht) mit Personal, Zeiten, Arbeiten, Material, Fotos.
// So bleiben Repo-Ordner, Zusammenfassung je Baustelle und alte Berichte unverändert.
const istTb = (r) => (r.art || 'tagesbericht') === 'tagesbericht';
const autorVon = (r) => ((r.fremd && r.erstelltVon) || r.erstelltVon || settings.author || '').trim();

async function tagBerichte(datum, autor = null) {
  const wer = (autor ?? (settings.author || '')).trim().toLowerCase();
  return (await db.allReports())
    .filter((r) => istTb(r) && r.datum === datum && autorVon(r).toLowerCase() === wer)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

// Stunden-Einträge aus einem gespeicherten Tagesbericht neu bilden: neue/geänderte schreiben,
// weggefallene löschen. Gelöschter Bericht = Bericht ohne Personal.
// Nur Tagesberichte, die im Reiter Stunden neu angelegt wurden (stundenAusBericht), erzeugen Stunden.
// Ältere Tagesberichte nicht, weil es für sie schon eigene Stunden-Einträge gibt (sonst doppelt).
async function tagesStundenUebernehmen(report) {
  const neu = report.stundenAusBericht ? stundenAusTagesbericht(report, autorVon(report)) : [];
  const alt = (await db.allStunden()).filter((e) => e.berichtId === report.id);
  const altMap = new Map(alt.map((e) => [e.id, e]));
  for (const e of neu) {
    const vorher = altMap.get(e.id);
    if (vorher && stundeGleich(vorher, e)) continue;
    if (vorher) { e.createdAt = vorher.createdAt; if (vorher.datum.slice(0, 7) !== e.datum.slice(0, 7)) db.markStundenDirty(vorher); }
    await db.putStunde(e);
  }
  const bleibt = new Set(neu.map((e) => e.id));
  for (const e of alt) if (!bleibt.has(e.id)) await db.deleteStunde(e);
}

// Doppelt eingetragen? Dieselbe Person hat am Tag schon Stunden aus dem Bericht eines anderen.
async function tagDoppelt(datum, berichte) {
  const eigene = new Set(berichte.map((r) => r.id));
  const namen = new Set(berichte.flatMap((r) => crewOf(r).map((e) => (e.personId || e.name || '').toLowerCase())));
  return (await db.allStunden()).filter((e) => e.datum === datum && e.berichtId && !eigene.has(e.berichtId)
    && (namen.has((e.personId || '').toLowerCase()) || namen.has((e.name || '').toLowerCase())));
}

async function renderTag(datum, autor) {
  const berichte = await tagBerichte(datum, autor);
  const fremd = autor && autor.trim().toLowerCase() !== (settings.author || '').trim().toLowerCase();
  appbar.innerHTML = `<h1 class="small"><span>Tagesbericht</span><span class="sub">${weekday(datum)}, ${formatDate(datum)}${fremd ? ` · von ${esc(autor)}` : ''}</span></h1>
    <button class="icon-btn" id="tag-pdf" aria-label="Als PDF teilen">${ICON.share}</button>`;
  if (!berichte.length) {
    view.innerHTML = `<div class="empty"><h2>Kein Tagesbericht</h2><p>Für ${formatDate(datum)} gibt es auf diesem Handy keinen Tagesbericht.</p>
      <a class="btn primary" href="#/neu-tb/${datum}">Tagesbericht anlegen</a></div>`;
    $('#tag-pdf').hidden = true;
    return;
  }
  const files = await Promise.all(berichte.map((r) => db.filesFor(r.id)));
  const wetter = berichte.find((r) => (r.wetter || []).length || r.temperatur) || berichte[0];
  const wetterText = [(wetter.wetter || []).map((id) => WETTER.find((w) => w.id === id)).filter(Boolean).map((w) => `${w.icon} ${w.label}`).join(', '),
    wetter.temperatur ? `${wetter.temperatur} °C` : ''].filter(Boolean).join(' · ');

  // Stunden je Person über alle Baustellen des Tages
  const proPerson = new Map();
  for (const r of berichte) {
    const rp = new Map();
    for (const p of rapportPostenOf(r)) rp.set(p.personId || p.name, (rp.get(p.personId || p.name) || 0) + (Number(String(p.stunden).replace(',', '.')) || 0));
    for (const e of crewOf(r)) {
      const k = e.personId || e.name;
      const x = proPerson.get(k) || { name: e.name, stunden: 0, baustellen: 0, rapport: 0 };
      x.stunden += entryHours(e) || 0;
      x.baustellen += 1;
      x.rapport += rp.get(k) || 0;
      proPerson.set(k, x);
    }
  }
  const gesamt = [...proPerson.values()].reduce((a, x) => a + x.stunden, 0);
  const rapportGesamt = [...proPerson.values()].reduce((a, x) => a + x.rapport, 0);
  const doppelt = await tagDoppelt(datum, berichte);

  const block = (r, i) => {
    const crew = crewOf(r);
    const rp = rapportPostenOf(r);
    const n = files[i].filter((f) => !f.fotoAufmass && !f.planMarkierung && !f.raumAufmass).length;
    return `<section class="section tag-bs">
      <h2>Baustelle ${i + 1} <span class="h-right">${formatHours(workedHours(r))}</span></h2>
      <div class="tag-bs-kopf">${ICON.pin}<span><b>${esc(r.baustelle || 'Ohne Baustelle')}</b>${r.adresse ? `<small>${esc(r.adresse)}</small>` : ''}</span></div>
      <div class="crew-sum">${crew.length ? crew.map((e) => `<div class="kv"><span>${esc(e.name)} <small>${esc(e.beginn || '–')}–${esc(e.ende || '–')}${Number(e.pause) ? `, ${e.pause} min Pause` : ''}</small></span><b>${formatHours(entryHours(e))}</b></div>`).join('')
        : '<div class="kv"><span>Noch kein Personal eingetragen.</span></div>'}</div>
      ${gewerkeText(r) ? `<p class="tag-zeile"><b>Art der Arbeit:</b> ${esc(gewerkeText(r))}</p>` : ''}
      ${(r.taetigkeiten || '').trim() ? `<p class="tag-zeile"><b>Gemacht:</b> ${esc(r.taetigkeiten)}</p>` : ''}
      ${(r.material || '').trim() ? `<p class="tag-zeile"><b>Material:</b> ${esc(r.material)}</p>` : ''}
      ${rp.length ? `<p class="tag-zeile rapport"><b>Rapport:</b> ${rp.map((p) => `${esc(p.name)} ${formatHours(Number(String(p.stunden).replace(',', '.')) || null)}${p.arbeit ? ` (${esc(p.arbeit)})` : ''}`).join(', ')}</p>` : ''}
      ${(r.bemerkungen || '').trim() ? `<p class="tag-zeile"><b>Bemerkungen:</b> ${esc(r.bemerkungen)}</p>` : ''}
      <div class="meta tag-meta">${syncPill(r)}${n ? `<span>${ICON.clip} ${n}</span>` : ''}</div>
      <a class="btn soft block" href="#/bericht/${encodeURIComponent(r.id)}">${ICON.pencil} Baustelle ${i + 1} bearbeiten</a>
    </section>`;
  };

  view.innerHTML = `
    ${wetterText ? `<div class="tag-wetter">${esc(wetterText)}</div>` : ''}
    ${doppelt.length ? `<div class="banner">${ICON.info}<div>Achtung: ${esc([...new Set(doppelt.map((e) => e.name))].join(', '))} ${new Set(doppelt.map((e) => e.name)).size === 1 ? 'hat' : 'haben'} an diesem Tag schon Stunden aus dem Tagesbericht von ${esc([...new Set(doppelt.map((e) => e.erstelltVon || 'jemand anderem'))].join(', '))}. Bitte prüfen, dass nichts doppelt gezählt wird.</div></div>` : ''}
    ${berichte.map(block).join('')}
    <a class="btn primary block" href="#/neu-tb/${datum}" style="margin:4px 0 18px">${ICON.plus} Weitere Baustelle an diesem Tag</a>
    <section class="section">
      <h2>Stunden an diesem Tag <span class="h-right">${formatHours(gesamt)}</span></h2>
      <p class="hint" style="margin-top:0">Daraus entsteht der Stundennachweis jeder Person. Ein eigener Stunden-Eintrag ist nicht nötig.</p>
      <div class="crew-sum" style="margin-top:10px">
        ${[...proPerson.values()].map((x) => `<div class="kv"><span>${esc(x.name)}${x.baustellen > 1 ? ` <small>(${x.baustellen} Baustellen)</small>` : ''}</span><b>${formatHours(x.stunden)}</b></div>`).join('')}
        ${rapportGesamt ? `<div class="kv rp-teil"><span>davon normale Stunden</span><b>${formatHours(gesamt - rapportGesamt)}</b></div>
        <div class="kv rp-teil rapport"><span>davon Rapport (Regie)</span><b>${formatHours(rapportGesamt)}</b></div>` : ''}
        <div class="kv total"><span>Gesamt</span><b>${formatHours(gesamt)}</b></div>
      </div>
    </section>`;
  window.scrollTo(0, 0);

  $('#tag-pdf').onclick = async () => {
    toast('PDF wird erstellt …', 8000);
    let file;
    try {
      const items = berichte.map((r, i) => ({ r, files: files[i] }));
      const blob = await buildSammelPdf({
        titel: `${weekday(datum)}, ${formatDate(datum)}`, von: datum, bis: datum, items, author: autor || settings.author, tagesbericht: true,
      });
      file = new File([blob], `Tagesbericht_${datum}${berichte.length === 1 ? `_${slug(berichte[0].baustelle || '')}` : ''}.pdf`, { type: 'application/pdf' });
    } catch (err) {
      toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
      return;
    }
    hideToast();
    await sharePdfFile(file, `Tagesbericht ${formatDate(datum)}`, []);
  };
}

// ---------- Eigenes Konto, Kolonnenführer, zusammengefügter Tagesbericht (ab 1.87.0) ----------
let kolonnenSicht = false; // Admin oder Kolonnenführer: sieht den Reiter „Tagesberichte“
let kolonnenMonat = today().slice(0, 7);

// Die Person aus der Personal-Liste, die zum angemeldeten Konto (Name in den Einstellungen) gehört
async function ichAlsPerson() {
  const name = (settings.author || '').trim();
  if (!name) return null;
  const p = (await db.allPeople()).find((x) => !x.archived && gleicherName(x.name, name));
  return p ? { personId: p.id, name: p.name, kategorie: kategorieOf(p), funktion: '' } : { personId: null, name, kategorie: '', funktion: '' };
}

async function istKolonnenfuehrer() {
  const name = (settings.author || '').trim();
  if (!name) return false;
  return (await db.allPeople()).some((x) => x.kolonnenfuehrer && !x.archived && gleicherName(x.name, name));
}

// Namen der Admin-Geräte (aus der Geräteliste im Repo, höchstens stündlich neu geholt)
const ADMIN_NAMEN_KEY = 'tagesberichte.adminNamen';
function adminNamen() {
  let gemerkt = {};
  try { gemerkt = JSON.parse(localStorage.getItem(ADMIN_NAMEN_KEY) || '{}'); } catch { /* leer */ }
  if (isConfigured(settings) && navigator.onLine && Date.now() - (gemerkt.zeit || 0) > 3600000) {
    ladeGeraete(settings).then((g) => {
      localStorage.setItem(ADMIN_NAMEN_KEY, JSON.stringify({ zeit: Date.now(), namen: [...new Set(g.filter((x) => x.admin).map((x) => x.name).filter(Boolean))] }));
    }).catch(() => {});
  }
  return [...(gemerkt.namen || []), ...(isAdmin() && settings.author ? [settings.author] : [])];
}

// Tagesberichte eines Tages von allen Verfassern, ohne Büro-Personen
async function kolonnenBerichte(datum, leute) {
  const buero = leute.filter((p) => kategorieOf(p) === BUERO).map((p) => p.name);
  return mitAdminTagen(await db.allReports())
    .filter((r) => istTb(r) && r.datum === datum && !buero.some((n) => gleicherName(n, autorVon(r))))
    .map(fuerAdmin)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

async function kolonnenStatus(datum, berichte, leute) {
  const stunden = (await db.allStunden()).filter((e) => e.datum === datum && ['urlaub', 'krank', 'berufsschule', 'feiertag'].includes(e.typ));
  const antraege = urlaubLokal().antraege.filter((a) => a.status === 'genehmigt' && !a.ereignis && a.von <= datum && datum <= a.bis);
  const abwesend = (p) => {
    const wer = { personId: p.id, name: p.name };
    return Boolean(feiertag(datum)) || antraege.some((a) => a.betrieb || gehoertZu(a, wer)) || stunden.some((e) => gehoertZu(e, wer));
  };
  const erwartet = erwartetePersonen(leute, datum, { admins: adminNamen(), abwesend });
  return tagStatus(berichte, erwartet, autorVon);
}

// Auswahl in Stunden › Tagesberichte (ab 1.88.0): Baustelle und Zeitraum (Monat, von–bis oder alle)
const kolonnenFilter = { bs: '', zeitraum: 'monat', von: '', bis: '' };

function kolonnenImZeitraum(datum) {
  const d = datum || '';
  if (kolonnenFilter.zeitraum === 'monat') return d.startsWith(kolonnenMonat);
  if (kolonnenFilter.zeitraum === 'vonbis') return (!kolonnenFilter.von || d >= kolonnenFilter.von) && (!kolonnenFilter.bis || d <= kolonnenFilter.bis);
  return true;
}

// Letzter Tag eines Monats „JJJJ-MM“ als „JJJJ-MM-TT“
function letzterTag(ym) {
  const [j, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(j, m, 0).getDate()).padStart(2, '0')}`;
}

async function renderKolonne() {
  appbar.innerHTML = '<h1>Stunden</h1>';
  if (!kolonnenSicht) { location.replace('#/stunden'); return; }
  const leute = await db.allPeople();
  const buero = leute.filter((p) => kategorieOf(p) === BUERO).map((p) => p.name);
  const alleTb = mitAdminTagen(await db.allReports()).filter((r) => istTb(r) && r.datum && !buero.some((n) => gleicherName(n, autorVon(r)))).map(fuerAdmin);
  const sites = await db.allSites();
  const siteName = (id) => sites.find((x) => x.id === id)?.name || alleTb.find((r) => siteKey(r) === id)?.baustelle || 'Ohne Baustelle';
  const siteIds = [...new Set(alleTb.map(siteKey).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'de'));
  if (kolonnenFilter.bs && !siteIds.includes(kolonnenFilter.bs)) kolonnenFilter.bs = '';
  const f = kolonnenFilter;
  const bs = f.bs;
  const alle = alleTb.filter((r) => kolonnenImZeitraum(r.datum) && (!bs || siteKey(r) === bs));
  const tage = [...new Set(alle.map((r) => r.datum))].sort().reverse();
  const heute = today();
  const karten = [];
  let summeH = 0;
  for (const datum of tage) {
    const berichte = alle.filter((r) => r.datum === datum);
    const z = zusammenfuegen(berichte, autorVon);
    // Stunden aus dem zusammengefügten Tag: jede Person nur einmal (siehe zusammenfuegen)
    const h = z.reduce((a, r) => a + (workedHours(r) || 0), 0);
    summeH += h;
    const pers = new Set(z.flatMap((r) => crewOf(r).map((e) => (e.name || '').toLowerCase()))).size;
    let sub;
    let pill = '';
    if (bs) {
      // Eine Baustelle: wer an dem Tag dort geschrieben hat, ohne „fehlt noch“ (das gilt für den ganzen Tag)
      const autoren = [...new Set(berichte.map((r) => autorVon(r)).filter(Boolean))];
      sub = `${siteName(bs)} · ${autoren.join(', ') || `${berichte.length} ${berichte.length === 1 ? 'Bericht' : 'Berichte'}`}`;
    } else {
      const st = await kolonnenStatus(datum, berichte, leute);
      const n = st.autoren.length;
      sub = st.vollstaendig
        ? `${n} ${n === 1 ? 'Bericht' : 'Berichte'} · ${z.map((x) => x.baustelle || 'Ohne Baustelle').join(' + ')}`
        : `${n} von ${n + st.fehlen.length} Berichten da · fehlt noch: ${st.fehlen.map((p) => p.name).join(', ')}`;
      pill = st.vollstaendig ? '<span class="pill ok">Zusammengefügt</span>'
        : datum >= heute ? '<span class="pill pending">Wartet</span>' : '<span class="pill error">Unvollständig</span>';
    }
    karten.push({ datum, html: `<a class="rcard stunde" href="#/kolonne/${datum}">
      <div class="date"><b>${Number(datum.slice(8))}</b><span>${weekday(datum).slice(0, 2)}</span></div>
      <div class="body"><div class="title">Tagesbericht ${esc(weekday(datum))}</div><div class="preview">${esc(sub)}</div>
      <div class="meta">${pill}<span>${pers} ${pers === 1 ? 'Person' : 'Personen'}</span></div></div>
      <div class="hours">${formatHours(h)}</div></a>` });
  }
  // Gruppen: im Monat nach Kalenderwoche, sonst nach Monat
  const gruppen = [];
  for (const k of karten) {
    const g = f.zeitraum === 'monat' ? `KW ${kw(k.datum)}` : monatLabel(k.datum.slice(0, 7));
    if (!gruppen.length || gruppen[gruppen.length - 1].g !== g) gruppen.push({ g, karten: [] });
    gruppen[gruppen.length - 1].karten.push(k);
  }
  const leer = f.zeitraum === 'monat' && !bs
    ? `Für diesen Monat gibt es noch keinen Tagesbericht.${isAdmin() ? '' : ' Tippe oben rechts in „Berichte“ auf Abgleichen, um die Berichte der Kollegen zu holen.'}`
    : 'Keine Tagesberichte in dieser Auswahl.';
  view.innerHTML = `
    ${ansichtUmschalter('tagesberichte')}
    <div class="kol-filter">
      <label class="field"><span>Baustelle</span><select id="kf-bs">
        <option value="">Alle Baustellen</option>
        ${siteIds.map((id) => `<option value="${esc(id)}" ${id === bs ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('')}
      </select></label>
      <div class="field"><span>Zeitraum</span><div class="seg three" id="kf-zeit" role="radiogroup" aria-label="Zeitraum">
        <button type="button" role="radio" data-z="monat" aria-checked="${f.zeitraum === 'monat'}">Monat</button>
        <button type="button" role="radio" data-z="vonbis" aria-checked="${f.zeitraum === 'vonbis'}">Von – bis</button>
        <button type="button" role="radio" data-z="alle" aria-checked="${f.zeitraum === 'alle'}">Alle</button>
      </div></div>
      ${f.zeitraum === 'vonbis' ? `<div class="row">
        <label class="field"><span>Von</span><input type="date" id="kf-von" value="${esc(f.von)}"></label>
        <label class="field"><span>Bis</span><input type="date" id="kf-bis" value="${esc(f.bis)}"></label>
      </div>` : ''}
    </div>
    <p class="hint" style="margin:0 2px 12px">${bs ? `Nur Tagesberichte der Baustelle ${esc(siteName(bs))}.` : 'Ein Tagesbericht pro Tag, zusammengefügt aus den Berichten aller Mitarbeiter (ohne Büro).'}</p>
    ${f.zeitraum === 'monat' ? `<div class="month-nav">
      <button class="icon-btn" id="m-prev" aria-label="Vorheriger Monat">${ICON.back}</button>
      <b>${monatLabel(kolonnenMonat)}</b>
      <button class="icon-btn" id="m-next" aria-label="Nächster Monat"><span class="flip">${ICON.back}</span></button>
    </div>` : ''}
    ${tage.length ? `<div class="crew-sum kol-summe"><div class="kv total"><span>${tage.length} ${tage.length === 1 ? 'Tag' : 'Tage'}</span><b>${formatHours(summeH)}</b></div></div>
      <button class="btn soft block" id="kf-pdf" style="margin:0 0 ${isAdmin() ? 8 : 14}px">${ICON.share} Auswahl als PDF</button>
      ${isAdmin() ? `<button class="btn soft block" id="kf-admin" style="margin:0 0 14px">${ICON.doc} Als Admin bearbeiten</button>` : ''}` : ''}
    ${gruppen.length ? gruppen.map((w) => `<div class="month"><span>${esc(w.g)}</span><span>${w.karten.length} ${w.karten.length === 1 ? 'Tag' : 'Tage'}</span></div>
      <div class="card-list">${w.karten.map((k) => k.html).join('')}</div>`).join('')
    : `<p class="hint" style="text-align:center;margin:28px 0">${leer}</p>`}`;
  ansichtUmschalterBinden();
  $('#kf-bs').onchange = (e) => { kolonnenFilter.bs = e.target.value; renderKolonne(); };
  $$('#kf-zeit button').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.z === 'vonbis' && !kolonnenFilter.von && !kolonnenFilter.bis) {
        kolonnenFilter.von = `${kolonnenMonat}-01`;
        kolonnenFilter.bis = letzterTag(kolonnenMonat);
      }
      kolonnenFilter.zeitraum = b.dataset.z;
      renderKolonne();
    };
  });
  if ($('#kf-von')) {
    $('#kf-von').onchange = (e) => { kolonnenFilter.von = e.target.value; renderKolonne(); };
    $('#kf-bis').onchange = (e) => { kolonnenFilter.bis = e.target.value; renderKolonne(); };
  }
  if ($('#m-prev')) {
    $('#m-prev').onclick = () => { kolonnenMonat = shiftMonth(kolonnenMonat, -1); renderKolonne(); };
    $('#m-next').onclick = () => { kolonnenMonat = shiftMonth(kolonnenMonat, 1); renderKolonne(); };
  }
  if ($('#kf-admin')) {
    // Admin-Tabelle mit derselben Baustelle; sie zeigt einen Monat (bei „Alle“/„Von – bis“ den des neuesten Tages)
    $('#kf-admin').onclick = () => {
      atMonat = f.zeitraum === 'monat' ? kolonnenMonat : tage[0].slice(0, 7);
      atBs = bs; atTag = ''; atTab = 'stunden'; atZurueck = '#/tagesberichte';
      location.hash = '#/admin-tabelle';
    };
  }
  if ($('#kf-pdf')) {
    $('#kf-pdf').onclick = async () => {
      toast('PDF wird erstellt …', 15000);
      let file;
      try {
        const items = [];
        for (const datum of [...tage].reverse()) {
          const berichte = alle.filter((r) => r.datum === datum);
          const files = await Promise.all(berichte.map((r) => db.filesFor(r.id)));
          for (const z of zusammenfuegen(berichte, autorVon)) {
            items.push({ r: z, files: z.berichtIds.flatMap((id) => files[berichte.findIndex((r) => r.id === id)] || []) });
          }
        }
        const von = tage[tage.length - 1];
        const bis = tage[0];
        const autoren = [...new Set(alle.map((r) => autorVon(r)).filter(Boolean))];
        // Ein Tag: wie der zusammengefügte Tagesbericht; mehrere Tage: Zusammenfassung (Zeitraum steht darunter)
        const einTag = von === bis;
        const blob = await buildSammelPdf({
          titel: einTag ? `${bs ? `${siteName(bs)}, ` : ''}${weekday(von)}, ${formatDate(von)}` : `Tagesberichte ${bs ? siteName(bs) : 'alle Baustellen'}`,
          von, bis, items, author: autoren.join(', '), tagesbericht: einTag,
        });
        file = new File([blob], `Tagesberichte_${bs ? `${slug(siteName(bs))}_` : ''}${von}_bis_${bis}.pdf`, { type: 'application/pdf' });
      } catch (err) {
        toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
        return;
      }
      hideToast();
      await sharePdfFile(file, 'Tagesberichte', []);
    };
  }
}

async function renderKolonnenTag(datum) {
  appbar.innerHTML = `<button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small"><span>Tagesbericht</span><span class="sub">${weekday(datum)}, ${formatDate(datum)}</span></h1>
    <button class="icon-btn" id="tag-pdf" aria-label="Als PDF teilen">${ICON.share}</button>`;
  $('#back').onclick = () => (location.hash = '#/tagesberichte');
  if (!kolonnenSicht) { location.replace('#/stunden'); return; }
  const leute = await db.allPeople();
  const tagAlle = await kolonnenBerichte(datum, leute);
  // Ist in der Liste eine Baustelle gewählt, zeigt der Tag nur diese Baustelle
  const nurBs = kolonnenFilter.bs && tagAlle.some((r) => siteKey(r) === kolonnenFilter.bs) ? kolonnenFilter.bs : '';
  const berichte = nurBs ? tagAlle.filter((r) => siteKey(r) === nurBs) : tagAlle;
  if (!berichte.length) {
    view.innerHTML = `<div class="empty"><h2>Kein Tagesbericht</h2><p>Für ${formatDate(datum)} gibt es auf diesem Handy noch keinen Tagesbericht.</p></div>`;
    $('#tag-pdf').hidden = true;
    return;
  }
  const st = await kolonnenStatus(datum, tagAlle, leute);
  const teile = zusammenfuegen(berichte, autorVon);
  const files = await Promise.all(berichte.map((r) => db.filesFor(r.id)));
  const filesVon = (z) => z.berichtIds.flatMap((id) => files[berichte.findIndex((r) => r.id === id)] || []);
  const wetter = teile.find((r) => (r.wetter || []).length || r.temperatur) || teile[0];
  const wetterText = [(wetter.wetter || []).map((id) => WETTER.find((w) => w.id === id)).filter(Boolean).map((w) => `${w.icon} ${w.label}`).join(', '),
    wetter.temperatur ? `${wetter.temperatur} °C` : ''].filter(Boolean).join(' · ');

  const proPerson = new Map();
  for (const z of teile) {
    for (const e of crewOf(z)) {
      const k = (e.name || '').toLowerCase();
      const x = proPerson.get(k) || { name: e.name, stunden: 0 };
      x.stunden += entryHours(e) || 0;
      proPerson.set(k, x);
    }
  }
  const gesamt = [...proPerson.values()].reduce((a, x) => a + x.stunden, 0);
  const rapportGesamt = teile.reduce((a, z) => a + (rapportStunden(z) || 0), 0);
  const zeilen = (text, cls = '') => text.split('\n').filter((t) => t.trim()).map((t) => {
    const m = /^([^:]{2,60}):\s(.*)$/.exec(t);
    return `<p class="tag-zeile ${cls}">${m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(t)}</p>`;
  }).join('');

  const block = (z, i) => {
    const crew = crewOf(z);
    const rp = rapportPostenOf(z);
    const n = filesVon(z).filter((f) => !f.fotoAufmass && !f.planMarkierung && !f.raumAufmass).length;
    return `<section class="section tag-bs">
      <h2>Baustelle ${i + 1} <span class="h-right">${formatHours(workedHours(z))}</span></h2>
      <div class="tag-bs-kopf">${ICON.pin}<span><b>${esc(z.baustelle || 'Ohne Baustelle')}</b>${z.adresse ? `<small>${esc(z.adresse)}</small>` : ''}</span></div>
      <div class="crew-sum">${crew.map((e) => `<div class="kv"><span>${esc(e.name)} <small>${esc(e.beginn || '–')}–${esc(e.ende || '–')}${Number(e.pause) ? `, ${e.pause} min Pause` : ''}</small></span><b>${formatHours(entryHours(e))}</b></div>`).join('')}</div>
      ${gewerkeText(z) ? `<p class="tag-zeile"><b>Art der Arbeit:</b> ${esc(gewerkeText(z))}</p>` : ''}
      ${(z.taetigkeiten || '').trim() ? `<h3 class="kol-h">Was wurde gemacht?</h3>${zeilen(z.taetigkeiten)}` : ''}
      ${(z.material || '').trim() ? `<h3 class="kol-h">Material und Geräte</h3>${zeilen(z.material)}` : ''}
      ${rp.length ? `<p class="tag-zeile rapport"><b>Rapport:</b> ${rp.map((p) => `${esc(p.name)} ${formatHours(Number(String(p.stunden).replace(',', '.')) || null)}${p.arbeit ? ` (${esc(p.arbeit)})` : ''}`).join(', ')}</p>` : ''}
      ${(z.bemerkungen || '').trim() ? `<h3 class="kol-h">Bemerkungen</h3>${zeilen(z.bemerkungen)}` : ''}
      ${n ? `<div class="meta tag-meta"><span>${ICON.clip} ${n}</span></div>` : ''}
      <div class="kol-einzeln">${z.berichtIds.map((id) => { const r = berichte.find((x) => x.id === id); return `<a class="chip" href="#/${r?.adminTag ? 'admin-tabelle' : 'bericht'}/${encodeURIComponent(id)}">${esc(autorVon(r) || 'Bericht')}</a>`; }).join('')}</div>
    </section>`;
  };

  const n = st.autoren.length;
  view.innerHTML = `
    <div class="crew-sum kol-status">${st.vollstaendig ? '<span class="pill ok">Zusammengefügt</span>' : datum >= today() ? '<span class="pill pending">Wartet</span>' : '<span class="pill error">Unvollständig</span>'}
      <span>${st.vollstaendig ? `Alle haben ihren Bericht geschrieben: ${esc(st.autoren.join(', '))}.` : `${n} von ${n + st.fehlen.length} Berichten da. Fehlt noch: ${esc(st.fehlen.map((p) => p.name).join(', '))}.`}</span></div>
    ${nurBs ? `<p class="hint kol-nur-bs">Nur Baustelle <b>${esc(berichte[0].baustelle || 'Ohne Baustelle')}</b> (Auswahl in der Liste). <button type="button" class="link-btn" id="kol-alle">Alle Baustellen zeigen</button></p>` : ''}
    ${wetterText ? `<div class="tag-wetter">${esc(wetterText)}</div>` : ''}
    ${teile.map(block).join('')}
    <section class="section">
      <h2>Stunden an diesem Tag <span class="h-right">${formatHours(gesamt)}</span></h2>
      <div class="crew-sum">
        ${[...proPerson.values()].map((x) => `<div class="kv"><span>${esc(x.name)}</span><b>${formatHours(x.stunden)}</b></div>`).join('')}
        ${rapportGesamt ? `<div class="kv rp-teil"><span>davon normale Stunden</span><b>${formatHours(gesamt - rapportGesamt)}</b></div>
        <div class="kv rp-teil rapport"><span>davon Rapport (Regie)</span><b>${formatHours(rapportGesamt)}</b></div>` : ''}
        <div class="kv total"><span>Gesamt</span><b>${formatHours(gesamt)}</b></div>
      </div>
    </section>
    <button class="btn primary block" id="kol-pdf" style="margin-bottom:${isAdmin() ? 10 : 24}px">${ICON.share} Tagesbericht als PDF</button>
    ${isAdmin() ? `<button class="btn soft block" id="kol-admin" style="margin-bottom:24px">${ICON.doc} Als Admin bearbeiten</button>` : ''}`;
  window.scrollTo(0, 0);

  const pdf = async () => {
    toast('PDF wird erstellt …', 8000);
    let file;
    try {
      const items = teile.map((z) => ({ r: z, files: filesVon(z) }));
      const blob = await buildSammelPdf({
        titel: `${weekday(datum)}, ${formatDate(datum)}`, von: datum, bis: datum, items, author: st.autoren.join(', '), tagesbericht: true,
      });
      file = new File([blob], `Tagesbericht_${datum}_${nurBs ? slug(berichte[0].baustelle || '') : 'alle'}.pdf`, { type: 'application/pdf' });
    } catch (err) {
      toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
      return;
    }
    hideToast();
    await sharePdfFile(file, `Tagesbericht ${formatDate(datum)}`, []);
  };
  $('#tag-pdf').onclick = pdf;
  $('#kol-pdf').onclick = pdf;
  if ($('#kol-alle')) $('#kol-alle').onclick = () => { kolonnenFilter.bs = ''; renderKolonnenTag(datum); };
  if ($('#kol-admin')) $('#kol-admin').onclick = () => {
    atMonat = datum.slice(0, 7); atTag = datum; atBs = nurBs; atTab = 'stunden'; atZurueck = `#/kolonne/${datum}`;
    location.hash = '#/admin-tabelle';
  };
}

async function renderStunden() {
  appbar.innerHTML = '<h1>Stunden</h1>';
  const person = stundenPerson();
  if (!person) {
    view.innerHTML = `${ansichtUmschalter('stunden')}<div class="empty">
        <h2>Stundennachweis</h2>
        <p>Hier trägst du jeden Tag deine Arbeitsstunden ein. Wähle zuerst, für wen die Stunden gelten.</p>
        <button class="btn primary" id="who-btn">${ICON.people} Mitarbeiter wählen</button></div>`;
    ansichtUmschalterBinden();
    $('#who-btn').onclick = () => chooseStundenPerson();
    return;
  }
  const key = personKey(person);
  let all = (await db.allStunden()).filter((e) => personKey(e) === key);
  // Was diese Person (oder der Administrator) auf einem anderen Gerät eingetragen hat,
  // kommt aus dem Repo dazu und lässt sich hier genauso bearbeiten.
  const remoteKey = `${stundenMonat}|${person.name}`;
  const remote = stundenRemoteCache.get(remoteKey);
  if (remote) {
    const geloescht = new Set(remote.geloescht);
    const lokal = new Map(all.map((e) => [e.id, e]));
    const dirty = db.stundenDirty()[`${key}|${stundenMonat}`];
    for (const r of remote.eintraege) {
      const l = lokal.get(r.id);
      // auf einem anderen Gerät geändert: neueren Stand hier übernehmen
      if (l && (r.updatedAt || 0) > (l.updatedAt || 0)) {
        const { stunden, ...neu } = r;
        await db.stundeVomRepo(neu);
        lokal.set(r.id, neu);
      }
    }
    // auf einem anderen Gerät gelöscht (und hier seitdem nicht geändert)
    if (!dirty) {
      for (const id of geloescht) if (lokal.has(id)) { await db.stundeVomRepoEntfernen(id); lokal.delete(id); }
    }
    all = [...lokal.values(), ...remote.eintraege.filter((e) => !lokal.has(e.id) && !geloescht.has(e.id) && !db.stundenGeloescht().has(e.id))
      .map(({ stunden, ...e }) => ({ ...e, fremd: true }))];
  }
  if (!remote && isConfigured(settings) && navigator.onLine && !stundenRemoteLaden.has(remoteKey)) {
    stundenRemoteLaden.add(remoteKey);
    loadStundenRemote(settings, stundenMonat, person.name)
      .then((data) => { stundenRemoteCache.set(remoteKey, data); if (location.hash === '#/stunden') renderStunden(); })
      .catch(() => {})
      .finally(() => stundenRemoteLaden.delete(remoteKey));
  }
  const list = sortStunden(all.filter((e) => e.datum.startsWith(stundenMonat))).reverse();
  const s = summe(list);

  // Pro Tag eine Karte: alle Einträge des Tages zusammen (mehrere Baustellen = ein Tagesbericht)
  const tageMap = new Map();
  for (const e of list) {
    if (!tageMap.has(e.datum)) tageMap.set(e.datum, []);
    tageMap.get(e.datum).push(e);
  }
  const weeks = [];
  for (const [datum, items] of tageMap) {
    const w = kw(datum);
    if (!weeks.length || weeks[weeks.length - 1].kw !== w) weeks.push({ kw: w, tage: [] });
    weeks[weeks.length - 1].tage.push({ datum, items: sortStunden(items) });
  }
  const ich = (settings.author || '').trim().toLowerCase();
  const card = ({ datum, items }) => {
    const d = parseDate(datum);
    const arbeit = items.filter((e) => hatZeiten(e.typ));
    const frei = items.filter((e) => !hatZeiten(e.typ));
    const h = arbeit.reduce((a, e) => a + (stundenOf(e) || 0), 0);
    const baustellen = [...new Set(arbeit.map((e) => e.baustelle || (e.typ === 'schule' ? 'Berufsschule' : 'Ohne Baustelle')))];
    const title = arbeit.length ? baustellen.join(' + ') : typLabel(frei[0].typ);
    const beginn = arbeit.map((e) => e.beginn).filter(Boolean).sort()[0];
    const ende = arbeit.map((e) => e.ende).filter(Boolean).sort().pop();
    const sub = arbeit.length
      ? [baustellen.length > 1 ? `${baustellen.length} Baustellen` : '', `${beginn || '–'} – ${ende || '–'}`, [...new Set(arbeit.map(gewerkeText).filter(Boolean))].join(', ')].filter(Boolean).join(' · ')
      : (frei[0].notiz || '');
    const tb = arbeit.filter((e) => e.berichtId);
    const von = [...new Set(tb.map((e) => e.erstelltVon).filter(Boolean))];
    const vonText = von.length ? (von.every((v) => v.trim().toLowerCase() === ich) ? 'von dir' : `von ${von.join(', ')}`) : '';
    const rp = tb.reduce((a, e) => a + (e.rapportStunden || 0), 0);
    const pills = [
      tb.length ? `<span class="pill ok">Tagesbericht</span>${vonText ? `<span>${esc(vonText)}</span>` : ''}` : '',
      arbeit.length > tb.length ? '<span class="pill local">Stunden-Eintrag</span>' : '',
      rp ? `<span class="pill pending">davon ${formatHours(rp)} Rapport</span>` : '',
      arbeit.length ? frei.map((e) => `<span class="pill art">${typLabel(e.typ)}</span>`).join('') : '',
      !arbeit.length ? `<span class="pill art">${typLabel(frei[0].typ)}</span>` : '',
    ].join('');
    return `<button type="button" class="rcard stunde ${arbeit.length ? '' : 'frei'}" data-datum="${datum}">
      <div class="date"><b>${d.getDate()}</b><span>${weekday(datum).slice(0, 2)}</span></div>
      <div class="body">
        <div class="title">${esc(title)}</div>
        <div class="preview">${esc(sub)}</div>
        ${pills ? `<div class="meta">${pills}</div>` : ''}
      </div>
      <div class="hours">${arbeit.length ? formatHours(h) : ''}</div></button>`;
  };
  const buero = await istBueroPerson(person);

  view.innerHTML = `
    ${ansichtUmschalter('stunden')}
    <button type="button" class="site-pick who" id="who-btn">
      <div class="avatar">${initials(person.name)}</div>
      <span><b>${esc(person.name)}</b><small>Stunden aus Tagesberichten für</small></span>${isAdmin() ? '<em>Ändern</em>' : ''}</button>
    <div class="month-nav">
      <button class="icon-btn" id="m-prev" aria-label="Vorheriger Monat">${ICON.back}</button>
      <b>${monatLabel(stundenMonat)}</b>
      <button class="icon-btn" id="m-next" aria-label="Nächster Monat"><span class="flip">${ICON.back}</span></button>
    </div>
    <div class="stats">
      <div class="stat"><b>${formatHours(s.stunden).replace(' h', '')}</b><span>Stunden</span></div>
      <div class="stat"><b>${s.arbeitstage}</b><span>Arbeitstage</span></div>
      <div class="stat"><b>${s.urlaub}<small> / ${s.krank}</small></b><span>Urlaub / Krank</span></div>
    </div>
    ${weeks.length ? weeks.map((w) => `
      <div class="month"><span>KW ${w.kw}</span><span>${formatHours(w.tage.reduce((a, t) => a + t.items.reduce((b, e) => b + (stundenOf(e) || 0), 0), 0))}</span></div>
      <div class="card-list">${w.tage.map(card).join('')}</div>`).join('')
    : `<p class="hint" style="text-align:center;margin:28px 0">${buero ? 'Für diesen Monat ist noch nichts eingetragen.' : 'Für diesen Monat gibt es noch keinen Tagesbericht.'}</p>`}
    ${buero ? '' : `<button class="btn soft block" id="abwesend" style="margin-top:18px">${ICON.plus} Urlaub, Krank, Berufsschule eintragen</button>`}
    <button class="btn soft block" id="stunden-sum" style="margin-top:10px">${ICON.doc} Zusammenfassung</button>
    ${list.length ? `<button class="btn soft block" id="stunden-pdf" style="margin-top:10px">${ICON.share} Stundennachweis als PDF</button>` : ''}
    ${isAdmin() ? `<button class="btn soft block" id="stunden-alle-pdf" style="margin-top:10px">${ICON.doc} Alle Mitarbeiter ${monatLabel(stundenMonat)} als PDF</button>` : ''}
    ${buero ? `<button class="fab" id="abwesend">${ICON.plus}<span>Stunden eintragen</span></button>`
    : `<a class="fab" href="#/neu-tb">${ICON.plus}<span>Neuer Tagesbericht</span></a>`}`;

  ansichtUmschalterBinden();
  $('#who-btn').onclick = () => {
    if (isAdmin()) chooseStundenPerson();
    else toast('Du siehst nur deine eigenen Stunden. Wechseln kann nur der Administrator.', 3500);
  };
  $('#m-prev').onclick = () => { stundenMonat = shiftMonth(stundenMonat, -1); renderStunden(); };
  $('#m-next').onclick = () => { stundenMonat = shiftMonth(stundenMonat, 1); renderStunden(); };
  $('#stunden-sum').onclick = () => openZusammenfassung({ art: 'tagesbericht' });
  // Ohne Tagesbericht nur noch Abwesenheiten (Urlaub, Krank, Feiertag, Berufsschule);
  // Büro-Personen tragen ihre Arbeitszeit weiter direkt ein.
  $('#abwesend').onclick = () => {
    const datum = stundenMonat === today().slice(0, 7) ? today() : `${stundenMonat}-01`;
    openStundeEditor(newStunde({
      personId: person.personId || null,
      name: person.name,
      datum,
      typ: buero ? 'arbeit' : '',
      // Büro: ohne Vorgabe, Zeiten trägt man selbst ein (Tomek 10.12.2026)
      beginn: '',
      ende: '',
      pause: '',
      ...(buero ? { baustelle: BUERO, gewerkFrei: BUERO } : {}),
    }), true, buero, { nurAbwesenheit: !buero });
  };
  $$('.rcard.stunde').forEach((b) => {
    b.onclick = async () => {
      const items = list.filter((x) => x.datum === b.dataset.datum);
      const tb = items.find((x) => x.berichtId);
      if (tb) {
        // Tagesbericht öffnen, aus dem die Stunden stammen
        const r = await db.getReport(tb.berichtId);
        if (r) { location.hash = `#/tag/${r.datum}${r.fremd && r.erstelltVon ? `/${encodeURIComponent(r.erstelltVon)}` : ''}`; return; }
        toast(`Diese Stunden stammen aus dem Tagesbericht von ${tb.erstelltVon || 'einem anderen Handy'}. Ändern kann sie, wer den Bericht geschrieben hat, oder der Administrator.`, 5000);
        return;
      }
      // alte Einträge und Abwesenheiten wie bisher bearbeiten
      const e = items[0];
      const { fremd, ...eintrag } = structuredClone(e);
      openStundeEditor(eintrag, false, buero, { nurAbwesenheit: !buero && !hatZeiten(e.typ) });
    };
  });
  const pdfBtn = $('#stunden-pdf');
  if (pdfBtn) pdfBtn.onclick = () => shareStundenPdf(person.name, stundenMonat, list);
  const alleBtn = $('#stunden-alle-pdf');
  if (alleBtn) alleBtn.onclick = () => { lohnDaten = null; location.hash = `#/lohn/${stundenMonat}`; };
}

// Monats-PDF für den Administrator: Stunden aller Mitarbeiter (aus dem Repo und von diesem Gerät),
// ohne die Stunden der Administratoren.
// Ab 1.89.0 erst als Tabelle (Lohn-Korrektur, renderLohn), dann das PDF.
async function stundenAlleLaden(ym) {
  const online = isConfigured(settings) && navigator.onLine;
  let remote = [];
  let geraete = [];
  try {
    if (online) [remote, geraete] = await Promise.all([loadStundenMonatAlle(settings, ym), ladeGeraete(settings).catch(() => [])]);
  } catch (err) {
    toast(`Stunden laden: ${err.message}`, 4000);
    return null;
  }
  const personen = new Map(remote.map((p) => [p.key, { name: p.name, eintraege: new Map(p.eintraege.map((e) => [e.id, e])) }]));
  // Einträge auf diesem Gerät (auch noch nicht hochgeladene) gehen vor, wenn sie neuer sind
  const geloescht = db.stundenGeloescht();
  for (const e of await db.allStunden()) {
    if (!e.datum.startsWith(ym)) continue;
    const key = namensSchluessel(e.name);
    if (!personen.has(key)) personen.set(key, { name: e.name, eintraege: new Map() });
    const p = personen.get(key);
    const alt = p.eintraege.get(e.id);
    if (!alt || (e.updatedAt || 0) >= (alt.updatedAt || 0)) p.eintraege.set(e.id, e);
  }
  // Administratoren (Admin-Handys und der Name in den Einstellungen dieses Geräts) sind ausgenommen.
  // Nicht die gerade im Reiter Stunden gewählte Person: der Administrator trägt dort auch für
  // Mitarbeiter ohne eigenes Handy ein, und deren Stunden gehören ins PDF.
  const admins = new Set([...geraete.filter((g) => g.admin).map((g) => g.name), settings.author]
    .filter(Boolean).map(namensSchluessel));
  const leute = await db.allPeople();
  const kategorie = (name) => {
    const p = leute.find((x) => namensSchluessel(x.name) === namensSchluessel(name));
    return p ? kategorieOf(p) : '';
  };
  const ordnung = (k) => (KATEGORIEN.indexOf(k) + 1) || 99;
  const liste = [...personen.entries()]
    .filter(([key]) => !admins.has(key))
    .map(([, p]) => ({ name: p.name, kategorie: kategorie(p.name), eintraege: [...p.eintraege.values()].filter((e) => !geloescht.has(e.id)) }))
    .filter((p) => p.eintraege.length)
    .sort((a, b) => ordnung(a.kategorie) - ordnung(b.kategorie) || a.name.localeCompare(b.name, 'de'));
  return { liste, online };
}

// ---------- Admin-Bearbeitung als Tabelle (nur Administrator, ab 1.89.0) ----------
// Stunden, Personal, Rapportstunden, Material und „Was gemacht“ mehrerer Berichte in einer Tabelle
// wie in Excel korrigieren. Die Korrektur liegt getrennt vom Bericht (korrektur.js); der Mitarbeiter
// sieht weiter, was er geschrieben hat. PDFs, Zusammenfassung und Materialliste des Administrators
// nehmen die korrigierte Fassung, ohne Markierung.

// Bericht so, wie der Administrator ihn weitergibt
const fuerAdmin = (r) => (isAdmin() ? mitKorrektur(r) : r);
// Dazu die Tage, die nur der Administrator angelegt hat (ab 1.90.0; keine echten Berichte, keine Stunden)
const mitAdminTagen = (liste) => (isAdmin() ? [...liste, ...adminTage()] : liste);

let atMonat = today().slice(0, 7);
let atBs = '';
let atTag = ''; // nur ein Tag (aus Stunden › Tagesberichte geöffnet)
let atZurueck = ''; // wohin der Zurück-Pfeil führt
let atTab = 'stunden';
let atEntwurf = new Map(); // berichtId -> Fassung in Arbeit (noch nicht gespeichert)
let atGeaendert = new Set();

const atBerichtArt = (r) => r.art === 'rapport' || istTb(r);
const atBreit = () => window.innerWidth >= 900;
const atKopie = (x) => JSON.parse(JSON.stringify(x ?? null));

// Fassung in Arbeit: gespeicherte Korrektur oder, ohne Korrektur, das Original
function atFassung(r) {
  if (!atEntwurf.has(r.id)) {
    const m = mitKorrektur(r);
    atEntwurf.set(r.id, {
      mitarbeiter: atKopie(m.mitarbeiter || []),
      rapportPosten: atKopie(m.rapportPosten || []),
      rapportAngefallen: m.rapportAngefallen ?? null,
      material: m.material || '',
      taetigkeiten: m.taetigkeiten || '',
    });
  }
  return atEntwurf.get(r.id);
}

const atDatum = (iso) => `${weekday(iso).slice(0, 2)} ${formatDate(iso).slice(0, 6)}`;
const atStd = (e) => { const h = entryHours(e); return h == null ? '' : formatHours(h).replace(' h', ''); };
const atAlt = (v) => `<small class="at-alt">${esc(v === '' || v == null ? 'leer' : String(v))}</small>`;

async function renderAdminTabelle(nurId = null) {
  appbar.innerHTML = `<button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small"><span>Admin-Bearbeitung</span><span class="sub" id="at-sub"></span></h1>`;
  $('#back').onclick = () => { location.hash = nurId ? `#/bericht/${encodeURIComponent(nurId)}` : (atZurueck || '#/einstellungen'); };
  if (!isAdmin()) {
    view.innerHTML = '<div class="empty"><h2>Nur für den Administrator</h2><p>Melde dich unter Einstellungen als Administrator an.</p></div>';
    return;
  }
  // Nicht geänderte Berichte immer frisch vom Gerät lesen (der Mitarbeiter kann sie inzwischen geändert haben)
  for (const id of [...atEntwurf.keys()]) if (!atGeaendert.has(id)) atEntwurf.delete(id);
  if (nurId) atTab = 'stunden';
  const alle = mitAdminTagen(await db.allReports()).filter((r) => atBerichtArt(r) && r.datum);
  const sites = await db.allSites();
  const leute = (await db.allPeople()).filter((p) => !p.archived);
  const siteName = (id) => sites.find((x) => x.id === id)?.name || alle.find((r) => siteKey(r) === id)?.baustelle || 'Ohne Baustelle';
  const nur = nurId ? alle.find((r) => r.id === nurId) : null;
  if (nurId && !nur) {
    view.innerHTML = '<div class="empty"><h2>Bericht nicht gefunden</h2><p>Dieser Bericht liegt nicht auf diesem Gerät.</p></div>';
    return;
  }
  const imMonat = alle.filter((r) => r.datum.startsWith(atMonat));
  const siteIds = [...new Set(imMonat.map(siteKey).filter(Boolean))].sort((a, b) => siteName(a).localeCompare(siteName(b), 'de'));
  if (atBs && !siteIds.includes(atBs)) atBs = '';
  if (atTag && !atTag.startsWith(atMonat)) atTag = '';
  const berichte = (nur ? [nur] : imMonat.filter((r) => (!atBs || siteKey(r) === atBs) && (!atTag || r.datum === atTag)))
    .sort((a, b) => a.datum.localeCompare(b.datum) || (a.baustelle || '').localeCompare(b.baustelle || '', 'de') || (a.createdAt || 0) - (b.createdAt || 0));
  const breit = atBreit();
  document.body.classList.toggle('at-pc', breit);

  view.innerHTML = `
    ${nur ? `<div class="banner">${ICON.info}<div>${esc(artLabel(nur))} vom ${formatDate(nur.datum)}, ${esc(nur.baustelle || 'ohne Baustelle')}, von ${esc(nur.erstelltVon || settings.author || '')}.</div></div>` : `
    <div class="at-filter">
      <div class="month-nav"><button class="icon-btn" id="at-prev" aria-label="Vorheriger Monat">${ICON.back}</button>
        <b>${monatLabel(atMonat)}</b>
        <button class="icon-btn" id="at-next" aria-label="Nächster Monat"><span class="flip">${ICON.back}</span></button></div>
      <label class="field"><span>Baustelle</span><select id="at-bs">
        <option value="">Alle Baustellen</option>
        ${siteIds.map((id) => `<option value="${esc(id)}" ${id === atBs ? 'selected' : ''}>${esc(siteName(id))}</option>`).join('')}
      </select></label>
      ${atTag ? `<p class="hint" style="margin:0 2px 8px">Nur ${esc(weekday(atTag))}, ${formatDate(atTag)}. <button type="button" class="link-btn" id="at-ganz">Ganzen Monat zeigen</button></p>` : ''}
    </div>
    <button type="button" class="btn soft block" id="at-neu-tag" style="margin-bottom:12px">${ICON.plus} Neuer Tag</button>`}
    ${breit ? '' : `<div class="seg" id="at-tabs" role="radiogroup" style="margin-bottom:10px">
      <button type="button" role="radio" data-tab="stunden" aria-checked="${atTab === 'stunden'}">Stunden + Personal</button>
      <button type="button" role="radio" data-tab="material" aria-checked="${atTab === 'material'}">Material + Texte</button></div>`}
    <div id="at-tabelle"></div>
    <div class="at-legende"><span><i class="at-l-ed"></i>vom Admin geändert (darunter: wie geschrieben)</span><span><i class="at-l-neu"></i>vom Admin dazugenommen</span><span><i class="at-l-weg"></i>vom Admin herausgenommen</span></div>
    <p class="hint">Der Mitarbeiter sieht weiter, was er geschrieben hat. Deine Fassung gilt für Bericht-PDF, Zusammenfassung, Materialliste und den zusammengefügten Tagesbericht, dort ohne Markierung.</p>
    <div class="row" style="margin:6px 0 10px">
      <button type="button" class="btn ghost" id="at-xlsx">${ICON.save} Excel herunterladen</button>
      <label class="btn ghost">${ICON.doc} Excel einlesen<input class="file-input" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" id="at-xlsx-in"></label>
    </div>
    <div class="savebar"><div class="savebar-inner">
      <button class="btn ghost" id="at-cancel">Verwerfen</button>
      <button class="btn primary" id="at-save">Speichern</button>
    </div></div>`;
  document.body.classList.add('editing');

  const sub = () => {
    const n = berichte.length;
    const g = [...atGeaendert].length;
    $('#at-sub').textContent = `${n} ${n === 1 ? 'Bericht' : 'Berichte'}${g ? ` · ${g} noch nicht gespeichert` : ''}`;
  };

  const zeichnen = () => {
    const el = $('#at-tabelle');
    const wrap = $('.at-wrap', el);
    const sl = wrap?.scrollLeft || 0;
    const st = wrap?.scrollTop || 0;
    if (!berichte.length) {
      el.innerHTML = `<p class="hint" style="text-align:center;margin:28px 0">Keine Tagesberichte oder Rapporte ${atBs ? 'für diese Baustelle ' : ''}in ${monatLabel(atMonat)}.</p>`;
    } else if (!breit && atTab === 'material') {
      el.innerHTML = atMaterialTabelle(berichte);
    } else {
      el.innerHTML = atStundenTabelle(berichte, { breit, leute });
    }
    const w2 = $('.at-wrap', el);
    if (w2) { w2.scrollLeft = sl; w2.scrollTop = st; }
    sub();
  };

  // Änderung übernehmen, dann neu zeichnen und den Fokus dahin zurück, wo er war
  const aendern = (rid, fn) => {
    const r = berichte.find((x) => x.id === rid);
    if (!r) return;
    fn(atFassung(r), r);
    atGeaendert.add(rid);
    setTimeout(() => {
      const a = document.activeElement;
      const ziel = a?.dataset?.f ? { r: a.dataset.r, k: a.dataset.k || '', f: a.dataset.f } : null;
      zeichnen();
      if (ziel) {
        const n = $$(`#at-tabelle [data-f="${ziel.f}"][data-r="${ziel.r}"]`).find((x) => (x.dataset.k || '') === ziel.k);
        n?.focus({ preventScroll: true });
      }
    }, 0);
  };

  const tabelle = $('#at-tabelle');
  tabelle.addEventListener('change', (ev) => {
    const t = ev.target;
    const { r: rid, k, f } = t.dataset;
    if (!rid || !f) return;
    const wert = t.value;
    if (f === 'neu') {
      const p = leute.find((x) => x.id === wert);
      if (!p) return;
      aendern(rid, (fa) => {
        const erste = fa.mitarbeiter[0];
        fa.mitarbeiter.push({
          personId: p.id, name: p.name, kategorie: kategorieOf(p),
          beginn: erste ? erste.beginn : '07:00', ende: erste ? erste.ende : '16:00', pause: erste ? erste.pause : 30,
        });
      });
      return;
    }
    aendern(rid, (fa, r) => {
      if (f === 'material' || f === 'taetigkeiten') { fa[f] = wert; return; }
      const e = fa.mitarbeiter.find((x) => personSchluessel(x) === k);
      if (!e) return;
      if (f === 'beginn' || f === 'ende') e[f] = wert;
      else if (f === 'pause') e.pause = wert === '' ? '' : Number(wert.replace(',', '.')) || 0;
      else if (f === 'rapStunden' || f === 'rapArbeit') atPostenSetzen(fa, r, e, f === 'rapStunden' ? { stunden: wert.replace(',', '.') } : { arbeit: wert });
    });
  });
  tabelle.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-aktion]');
    if (!b) return;
    const { r: rid, k, aktion } = b.dataset;
    if (aktion === 'oeffnen') { location.hash = `#/bericht/${encodeURIComponent(rid)}`; return; }
    if (aktion === 'tagweg') {
      const r = berichte.find((x) => x.id === rid);
      if (!r || !confirm(`Den Tag ${formatDate(r.datum)} (${r.baustelle || 'ohne Baustelle'}) löschen?`)) return;
      adminTagLoeschen(rid, settings.author || '');
      atEntwurf.delete(rid);
      atGeaendert.delete(rid);
      toast('Tag gelöscht.');
      runSync(false);
      renderAdminTabelle(nurId && nurId !== rid ? nurId : null);
      return;
    }
    aendern(rid, (fa, r) => {
      if (aktion === 'weg') {
        fa.mitarbeiter = fa.mitarbeiter.filter((x) => personSchluessel(x) !== k);
        fa.rapportPosten = fa.rapportPosten.filter((p) => personSchluessel(p) !== k);
        atRapportAngefallen(fa, r);
      } else if (aktion === 'zurueck') {
        const alt = (r.mitarbeiter || []).find((x) => personSchluessel(x) === k);
        if (alt && !fa.mitarbeiter.some((x) => personSchluessel(x) === k)) {
          fa.mitarbeiter.push(atKopie(alt));
          sortCrew(fa.mitarbeiter);
          const pa = postenVon(r, alt);
          if (pa) fa.rapportPosten.push(atKopie(pa));
          atRapportAngefallen(fa, r);
        }
      } else if (aktion === 'original') {
        // Ganze Zeile wieder wie geschrieben
        const alt = (r.mitarbeiter || []).find((x) => personSchluessel(x) === k);
        const i = fa.mitarbeiter.findIndex((x) => personSchluessel(x) === k);
        if (alt && i >= 0) fa.mitarbeiter[i] = atKopie(alt);
        fa.rapportPosten = fa.rapportPosten.filter((p) => personSchluessel(p) !== k);
        const pa = alt && postenVon(r, alt);
        if (pa) fa.rapportPosten.push(atKopie(pa));
        atRapportAngefallen(fa, r);
      }
    });
  });

  $$('#at-tabs [data-tab]').forEach((b) => {
    b.onclick = () => {
      atTab = b.dataset.tab;
      $$('#at-tabs [data-tab]').forEach((x) => x.setAttribute('aria-checked', x === b));
      zeichnen();
    };
  });
  if ($('#at-prev')) {
    $('#at-prev').onclick = () => { atMonat = shiftMonth(atMonat, -1); atTag = ''; renderAdminTabelle(); };
    $('#at-next').onclick = () => { atMonat = shiftMonth(atMonat, 1); atTag = ''; renderAdminTabelle(); };
    if ($('#at-ganz')) $('#at-ganz').onclick = () => { atTag = ''; renderAdminTabelle(); };
    $('#at-bs').onchange = (e) => { atBs = e.target.value; renderAdminTabelle(); };
  }

  $('#at-cancel').onclick = () => {
    if (atGeaendert.size && !confirm('Deine Änderungen verwerfen?')) return;
    atEntwurf = new Map();
    atGeaendert = new Set();
    zeichnen();
    toast('Verworfen.');
  };
  $('#at-save').onclick = async () => {
    if (!atGeaendert.size) { toast('Nichts geändert.'); return; }
    const alleById = new Map(alle.map((r) => [r.id, r]));
    let n = 0;
    for (const id of atGeaendert) {
      const r = alleById.get(id);
      if (r?.adminTag) { adminTagSetzen({ ...r, ...atEntwurf.get(id) }, settings.author || ''); n++; continue; }
      if (r && berichtKorrekturSetzen(r, atEntwurf.get(id), settings.author || '')) n++;
    }
    atEntwurf = new Map();
    atGeaendert = new Set();
    zeichnen();
    toast(n ? 'Gespeichert. Die Mitarbeiter sehen weiter ihre eigene Fassung.' : 'Gespeichert.', 3500);
    runSync(false);
    if (alle.some((r) => r.adminTag)) renderAdminTabelle(nurId);
  };
  if ($('#at-neu-tag')) $('#at-neu-tag').onclick = () => atNeuerTag(sites, (id) => { atTag = ''; renderAdminTabelle(); toast('Tag angelegt. Jetzt mit „+ Person“ Leute eintragen und speichern.', 4000); });

  $('#at-xlsx').onclick = () => atExcelHerunterladen(berichte, nur ? `${nur.baustelle || 'Bericht'}_${nur.datum}` : `${atBs ? siteName(atBs) : 'alle-Baustellen'}_${atMonat}`);
  $('#at-xlsx-in').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const n = await atExcelEinlesen(file, berichte, leute);
      for (const id of n.ids) atGeaendert.add(id);
      zeichnen();
      toast(n.zellen ? `${n.zellen} Werte aus der Excel-Datei übernommen. Prüfen und dann Speichern.` : 'In der Excel-Datei wurde nichts geändert.', 4500);
    } catch (err) {
      toast(`Excel-Datei konnte nicht gelesen werden: ${err.message}`, 4500);
    }
  };
  zeichnen();
}

// Neuer Tag nur beim Administrator: Datum und Baustelle wählen, Personen danach in der Tabelle
function atNeuerTag(sites, fertig) {
  const aktiv = sites.filter((x) => !x.archived).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
  const vorschlag = today().startsWith(atMonat) ? today() : `${atMonat}-01`;
  const { sheet, close } = openSheet(`
    <h2>Neuer Tag</h2>
    <p class="hint" style="margin-top:0">Den Tag siehst nur du. Bei den Mitarbeitern ändert sich nichts, auch nicht ihre Stunden.</p>
    <label class="field"><span>Datum</span><input type="date" id="nt-datum" value="${vorschlag}"></label>
    <label class="field"><span>Baustelle</span><select id="nt-bs">
      ${atBs && !atBs.startsWith('frei:') ? '' : '<option value="">Bitte wählen</option>'}
      ${aktiv.map((x) => `<option value="${esc(x.id)}" ${x.id === atBs ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
      <option value="__frei">Andere (eintippen)</option>
    </select></label>
    <label class="field" id="nt-frei-feld" hidden><span>Name der Baustelle</span><input type="text" id="nt-frei"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="nt-abbr">Abbrechen</button>
      <button type="button" class="btn primary" id="nt-ok">Anlegen</button>
    </div>`);
  $('#nt-bs', sheet).onchange = (e) => { $('#nt-frei-feld', sheet).hidden = e.target.value !== '__frei'; };
  $('#nt-abbr', sheet).onclick = close;
  $('#nt-ok', sheet).onclick = () => {
    const datum = $('#nt-datum', sheet).value;
    const wahl = $('#nt-bs', sheet).value;
    const site = aktiv.find((x) => x.id === wahl);
    const frei = $('#nt-frei', sheet).value.trim();
    if (!datum) { toast('Bitte ein Datum wählen.'); return; }
    if (!site && !(wahl === '__frei' && frei)) { toast('Bitte eine Baustelle wählen.'); return; }
    const r = {
      ...newReport(), art: 'tagesbericht', datum, rapportAngefallen: false,
      baustelleId: site ? site.id : null, baustelle: site ? site.name : frei, adresse: site?.adresse || '', auftrag: site?.auftrag || '',
      erstelltVon: settings.author || 'Admin', dirty: false,
    };
    adminTagSetzen(r, settings.author || '');
    close();
    atMonat = datum.slice(0, 7);
    runSync(false);
    fertig(r.id);
  };
}

// Rapport-Posten einer Person setzen (erster passender Posten); leer = Posten entfernen
function atPostenSetzen(fa, r, e, teil) {
  const k = personSchluessel(e);
  let p = fa.rapportPosten.find((x) => personSchluessel(x) === k);
  if (!p) {
    p = { personId: e.personId || null, name: e.name, kategorie: kategorieOf(e), stunden: '', arbeit: '' };
    fa.rapportPosten.push(p);
  }
  Object.assign(p, teil);
  if (!String(p.stunden ?? '').trim() && !String(p.arbeit ?? '').trim()) fa.rapportPosten = fa.rapportPosten.filter((x) => x !== p);
  atRapportAngefallen(fa, r);
}
function atRapportAngefallen(fa, r) {
  if (r.art === 'rapport') return;
  fa.rapportAngefallen = fa.rapportPosten.length ? true : (r.rapportAngefallen === true ? false : r.rapportAngefallen ?? null);
}

function atStundenTabelle(berichte, { breit, leute }) {
  const spalten = breit ? 10 : 7;
  let summeH = 0;
  let summeR = 0;
  const koerper = berichte.map((r) => {
    const fa = atFassung(r);
    // Admin-Tag: alles ist vom Admin, darum alle Zeilen grün
    const basis = r.adminTag ? { ...r, mitarbeiter: [], rapportPosten: [] } : r;
    const zeilen = sortCrew(zeilenVergleich(basis, fa).map((z) => ({ ...z, kategorie: z.e.kategorie, funktion: z.e.funktion, personId: z.e.personId })));
    const tb = istTb(r);
    const matGeaendert = fa.material !== (r.material || '');
    const wasGeaendert = fa.taetigkeiten !== (r.taetigkeiten || '');
    const kopf = `<tr class="at-grp"><td class="st">${esc(atDatum(r.datum))}</td>
      <td colspan="${breit ? 7 : spalten - 1}"><b>${esc(r.baustelle || 'Ohne Baustelle')}</b> · ${r.adminTag ? '<span class="at-admintag">vom Admin angelegt</span>' : `${esc(artLabel(r))}${r.erstelltVon ? ` · von ${esc(r.erstelltVon)}` : ''}`}
        ${r.adminTag ? `<button type="button" class="link-btn" data-aktion="tagweg" data-r="${esc(r.id)}">Tag löschen</button>`
          : `<button type="button" class="link-btn" data-aktion="oeffnen" data-r="${esc(r.id)}">öffnen</button>`}</td>
      ${breit ? `<td class="${matGeaendert ? 'ed' : ''}"><textarea rows="2" data-r="${esc(r.id)}" data-f="material">${esc(fa.material)}</textarea>${matGeaendert ? atAlt(r.material || '') : ''}</td>
        <td class="${wasGeaendert ? 'ed' : ''}"><textarea rows="2" data-r="${esc(r.id)}" data-f="taetigkeiten">${esc(fa.taetigkeiten)}</textarea>${wasGeaendert ? atAlt(r.taetigkeiten || '') : ''}</td>` : ''}</tr>`;
    const rows = zeilen.map((z) => {
      const e = z.e;
      const k = esc(personSchluessel(e));
      const id = esc(r.id);
      const p = postenVon(fa, e);
      const pa = z.alt ? postenVon(r, z.alt) : null;
      if (z.status === 'entfernt') {
        return `<tr class="at-weg"><td class="st"><s>${esc(e.name)}</s></td>${breit ? `<td><s>${esc(kategorieOf(e))}</s></td>` : ''}
          <td class="num"><s>${esc(e.beginn || '')}</s></td><td class="num"><s>${esc(e.ende || '')}</s></td><td class="num"><s>${esc(String(e.pause ?? ''))}</s></td>
          <td class="num"><s>${atStd(e)}</s></td><td colspan="2"><button type="button" class="link-btn" data-aktion="zurueck" data-r="${id}" data-k="${k}">zurückholen</button></td>${breit ? '<td></td><td></td>' : ''}</tr>`;
      }
      const h = entryHours(e) || 0;
      summeH += h;
      summeR += Number(String(p?.stunden ?? '').replace(',', '.')) || 0;
      const neu = z.status === 'neu' ? ' at-neu' : '';
      const zelle = (f, inhalt, alt, cls = '') => `<td class="${cls}${z.felder.has(f) ? ' ed' : ''}${neu}">${inhalt}${z.felder.has(f) ? atAlt(alt) : ''}</td>`;
      const ein = (f, wert, typ = 'text', extra = '') => `<input type="${typ}" data-r="${id}" data-k="${k}" data-f="${f}" value="${esc(String(wert ?? ''))}" ${extra}>`;
      return `<tr>
        <td class="st${neu}"><span class="at-name">${esc(e.name)}</span>
          ${z.status === 'geaendert' ? `<button type="button" class="at-mini" data-aktion="original" data-r="${id}" data-k="${k}" title="Wie geschrieben">↺</button>` : ''}
          <button type="button" class="at-mini" data-aktion="weg" data-r="${id}" data-k="${k}" aria-label="Herausnehmen" title="Herausnehmen">×</button></td>
        ${breit ? `<td class="${neu}">${esc(kategorieOf(e))}</td>` : ''}
        ${zelle('beginn', ein('beginn', e.beginn, 'time', 'step="300"'), z.alt?.beginn, 'num')}
        ${zelle('ende', ein('ende', e.ende, 'time', 'step="300"'), z.alt?.ende, 'num')}
        ${zelle('pause', ein('pause', e.pause, 'number', 'inputmode="numeric" min="0" step="5" class="at-kurz"'), z.alt?.pause, 'num')}
        ${zelle('stunden', `<b>${atStd(e)}</b>`, z.alt ? atStd(z.alt) : '', 'num')}
        ${tb ? zelle('rapStunden', ein('rapStunden', p?.stunden, 'text', 'inputmode="decimal" class="at-kurz"'), pa?.stunden ?? '', 'num')
          : `<td class="num at-leer${neu}">–</td>`}
        ${tb ? zelle('rapArbeit', ein('rapArbeit', p?.arbeit), pa?.arbeit ?? '') : `<td class="at-leer${neu}">–</td>`}
        ${breit ? `<td class="${neu}"></td><td class="${neu}"></td>` : ''}</tr>`;
    }).join('');
    const drin = new Set(fa.mitarbeiter.map((e) => e.personId).filter(Boolean));
    const frei = leute.filter((p) => !drin.has(p.id) && kategorieOf(p) !== 'Büro').sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const plus = `<tr class="at-plus"><td class="st"><select data-r="${esc(r.id)}" data-f="neu" aria-label="Person dazunehmen">
        <option value="">+ Person</option>${frei.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></td>
      <td colspan="${spalten - 1}"></td></tr>`;
    return `<tbody data-bericht="${esc(r.id)}">${kopf}${rows}${plus}</tbody>`;
  }).join('');
  return `<div class="at-wrap"><table class="at">
    <thead><tr><th class="st">Person</th>${breit ? '<th>Kategorie</th>' : ''}<th>Beginn</th><th>Ende</th><th>Pause</th><th>Std.</th><th>Rapport</th><th>Rapport-Arbeit</th>${breit ? '<th>Material und Geräte</th><th>Was gemacht</th>' : ''}</tr></thead>
    ${koerper}
    <tfoot><tr class="at-sum"><td class="st">Summe</td>${breit ? '<td></td>' : ''}<td></td><td></td><td></td><td class="num">${formatHours(summeH).replace(' h', '')}</td><td class="num">${summeR ? String(Math.round(summeR * 100) / 100).replace('.', ',') : ''}</td><td></td>${breit ? '<td></td><td></td>' : ''}</tr></tfoot>
  </table></div>`;
}

function atMaterialTabelle(berichte) {
  const rows = berichte.map((r) => {
    const fa = atFassung(r);
    const id = esc(r.id);
    const mg = fa.material !== (r.material || '');
    const wg = fa.taetigkeiten !== (r.taetigkeiten || '');
    return `<tr><td class="st">${esc(atDatum(r.datum))}<small class="at-bs">${esc(r.baustelle || 'Ohne Baustelle')}</small></td>
      <td class="${mg ? 'ed' : ''}"><textarea rows="3" data-r="${id}" data-f="material">${esc(fa.material)}</textarea>${mg ? atAlt(r.material || '') : ''}</td>
      <td class="${wg ? 'ed' : ''}"><textarea rows="3" data-r="${id}" data-f="taetigkeiten">${esc(fa.taetigkeiten)}</textarea>${wg ? atAlt(r.taetigkeiten || '') : ''}</td></tr>`;
  }).join('');
  return `<div class="at-wrap"><table class="at at-mat"><thead><tr><th class="st">Tag / Baustelle</th><th>Material und Geräte</th><th>Was gemacht</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ---------- Excel: Admin-Fassung herunterladen und wieder einlesen ----------
// Spalte „Kennung“ verbindet jede Zeile mit Bericht und Person; sie darf in Excel nicht geändert werden.

const AT_KOPF_STUNDEN = ['Datum', 'Baustelle', 'Art', 'Person', 'Kategorie', 'Beginn', 'Ende', 'Pause (Min.)', 'Stunden', 'Rapport (Std.)', 'Rapport-Arbeit', 'Kennung'];
const AT_KOPF_MATERIAL = ['Datum', 'Baustelle', 'Art', 'Verfasser', 'Material und Geräte', 'Was gemacht', 'Kennung'];

function atExcelHerunterladen(berichte, name) {
  if (!berichte.length) { toast('Keine Berichte in dieser Auswahl.'); return; }
  const F = { fett: true };
  const stunden = [[F, ...AT_KOPF_STUNDEN]];
  const material = [[F, ...AT_KOPF_MATERIAL]];
  for (const r of berichte) {
    const fa = atFassung(r);
    for (const e of sortCrew([...fa.mitarbeiter])) {
      const p = postenVon(fa, e);
      const h = entryHours(e);
      stunden.push([formatDate(r.datum), r.baustelle || '', artLabel(r), e.name || '', kategorieOf(e), e.beginn || '', e.ende || '',
        e.pause === '' || e.pause == null ? '' : Number(e.pause) || 0, h == null ? '' : Math.round(h * 100) / 100,
        istTb(r) && p?.stunden !== '' && p?.stunden != null ? Number(String(p.stunden).replace(',', '.')) || p.stunden : '', istTb(r) ? p?.arbeit || '' : '',
        `${r.id}|${personSchluessel(e)}`]);
    }
    material.push([formatDate(r.datum), r.baustelle || '', artLabel(r), r.erstelltVon || '', fa.material || '', fa.taetigkeiten || '', r.id]);
  }
  const daten = xlsxTabelle([
    ['Stunden und Personal', [12, 28, 13, 24, 13, 8, 8, 11, 9, 12, 28, 44], stunden],
    ['Material und Texte', [12, 28, 13, 22, 50, 50, 38], material],
  ]);
  const datei = `Admin-Bearbeitung_${slug(name)}.xlsx`;
  const blob = new Blob([daten], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (kannSpeichernUnter) dateiSpeichern(blob, datei);
  else dateiWeitergeben({ blob, name: datei, type: blob.type });
}

// Uhrzeit aus Excel: Text „7:00“ oder Bruchteil eines Tages (0,2916…)
function atZeitLesen(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const m = /^(\d{1,2})[:.](\d{2})/.exec(s);
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
  const x = Number(s.replace(',', '.'));
  if (Number.isFinite(x) && x >= 0 && x < 1) {
    const min = Math.round((x * 24 * 60) / 5) * 5;
    return `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  }
  return s;
}

async function atExcelEinlesen(file, berichte, leute) {
  const blaetter = await tabelleLesen({ name: file.name, type: file.type, blob: file });
  const byId = new Map(berichte.map((r) => [r.id, r]));
  const ids = new Set();
  let zellen = 0;
  const spalte = (kopf, name) => kopf.findIndex((x) => String(x || '').trim().toLowerCase() === name.toLowerCase());
  for (const b of blaetter) {
    const kopfIdx = b.zeilen.findIndex((z) => z.some((x) => String(x || '').trim() === 'Kennung'));
    if (kopfIdx < 0) continue;
    const kopf = b.zeilen[kopfIdx];
    const iK = spalte(kopf, 'Kennung');
    const istStunden = spalte(kopf, 'Beginn') >= 0;
    for (const z of b.zeilen.slice(kopfIdx + 1)) {
      const kennung = String(z[iK] || '').trim();
      if (!kennung) continue;
      const [rid, ...rest] = kennung.split('|');
      const r = byId.get(rid);
      if (!r) continue;
      const fa = atFassung(r);
      const wert = (name) => { const i = spalte(kopf, name); return i < 0 ? undefined : z[i] ?? ''; };
      if (!istStunden) {
        for (const [f, name] of [['material', 'Material und Geräte'], ['taetigkeiten', 'Was gemacht']]) {
          const v = wert(name);
          if (v !== undefined && String(v) !== (fa[f] || '')) { fa[f] = String(v); zellen++; ids.add(rid); }
        }
        continue;
      }
      const k = rest.join('|');
      let e = fa.mitarbeiter.find((x) => personSchluessel(x) === k);
      if (!e) {
        // Zeile für eine Person, die in der App herausgenommen oder neu ist
        const alt = (r.mitarbeiter || []).find((x) => personSchluessel(x) === k);
        const p = alt || leute.find((x) => personSchluessel({ personId: x.id }) === k);
        if (!p) continue;
        e = alt ? atKopie(alt) : { personId: p.id, name: p.name, kategorie: kategorieOf(p), beginn: '', ende: '', pause: '' };
        fa.mitarbeiter.push(e);
        zellen++;
        ids.add(rid);
      }
      for (const f of ['beginn', 'ende']) {
        const v = wert(f === 'beginn' ? 'Beginn' : 'Ende');
        if (v === undefined) continue;
        const t = atZeitLesen(v);
        if (t !== (e[f] || '')) { e[f] = t; zellen++; ids.add(rid); }
      }
      const pz = wert('Pause (Min.)');
      if (pz !== undefined) {
        const n = String(pz).trim() === '' ? '' : Number(String(pz).replace(',', '.')) || 0;
        if (String(n) !== String(e.pause ?? '')) { e.pause = n; zellen++; ids.add(rid); }
      }
      if (istTb(r)) {
        const p = postenVon(fa, e);
        const rs = wert('Rapport (Std.)');
        const ra = wert('Rapport-Arbeit');
        const neuS = rs === undefined ? p?.stunden ?? '' : String(rs).trim().replace('.', ',');
        const neuA = ra === undefined ? p?.arbeit ?? '' : String(ra).trim();
        if (String(neuS) !== String(p?.stunden ?? '').replace('.', ',') || neuA !== (p?.arbeit ?? '')) {
          atPostenSetzen(fa, r, e, { stunden: neuS, arbeit: neuA });
          zellen++;
          ids.add(rid);
        }
      }
    }
  }
  return { ids, zellen };
}

// ---------- Lohn-Korrektur vor dem Monats-PDF aller Mitarbeiter (nur Administrator) ----------
// Im Monats-PDF stehen die Stunden, die die Mitarbeiter geschrieben haben. Der Administrator kann sie
// hier für den Lohn nachbearbeiten; beim Mitarbeiter und in seinem eigenen Stundennachweis ändert
// sich nichts.

let lohnEntwurf = new Map(); // stundenId -> { beginn, ende, pause, typ }
let lohnDaten = null; // { ym, liste, online }

async function renderLohn(ym) {
  appbar.innerHTML = `<button class="icon-btn" id="back" aria-label="Zurück">${ICON.back}</button>
    <h1 class="small"><span>Stunden für den Lohn</span><span class="sub">${esc(monatLabel(ym))} · alle Mitarbeiter</span></h1>`;
  $('#back').onclick = () => { location.hash = '#/stunden'; };
  if (!isAdmin()) { location.replace('#/stunden'); return; }
  if (!lohnDaten || lohnDaten.ym !== ym) {
    view.innerHTML = '<p class="hint" style="text-align:center;margin-top:40px">Stunden aller Mitarbeiter werden geladen …</p>';
    const d = await stundenAlleLaden(ym);
    if (!d) { view.innerHTML = '<div class="empty"><h2>Stunden konnten nicht geladen werden</h2><p>Bitte später noch einmal versuchen.</p></div>'; return; }
    lohnDaten = { ym, ...d };
    lohnEntwurf = new Map();
  }
  const { liste, online } = lohnDaten;
  if (!liste.length) {
    view.innerHTML = `<div class="empty"><h2>Keine Stunden</h2><p>Für ${esc(monatLabel(ym))} hat noch kein Mitarbeiter Stunden eingetragen.</p></div>`;
    return;
  }
  const breit = atBreit();
  document.body.classList.toggle('at-pc', breit);
  document.body.classList.add('editing');
  const fassung = (e) => ({ ...mitLohnKorrektur(e), ...(lohnEntwurf.get(e.id) || {}) });

  view.innerHTML = `
    ${online ? '' : `<div class="banner">${ICON.info}<div>Ohne Netz: nur die Stunden, die auf diesem Gerät liegen.</div></div>`}
    <p class="hint" style="margin-top:0">Hier stehen die Stunden, wie die Mitarbeiter sie geschrieben haben. Was du änderst, gilt nur für das Monats-PDF. Beim Mitarbeiter bleibt alles, wie es ist.</p>
    <div id="lohn-tabelle"></div>
    <div class="at-legende"><span><i class="at-l-ed"></i>für den Lohn geändert (darunter: wie geschrieben)</span></div>
    <div class="savebar"><div class="savebar-inner">
      <button class="btn ghost" id="lohn-save">Speichern</button>
      <button class="btn primary" id="lohn-pdf">${ICON.share} PDF erstellen</button>
    </div></div>`;

  const zeichnen = () => {
    const el = $('#lohn-tabelle');
    const wrap = $('.at-wrap', el);
    const sl = wrap?.scrollLeft || 0;
    const koerper = liste.map((p) => {
      const eintraege = sortStunden([...p.eintraege]);
      let summeH = 0;
      const rows = eintraege.map((e) => {
        const f = fassung(e);
        const zeit = hatZeiten(f.typ);
        const h = zeit ? entryHours(f) || 0 : 0;
        summeH += h;
        const geaendert = (x) => String(f[x] ?? '') !== String(e[x] ?? '');
        const id = esc(e.id);
        const zelle = (x, inhalt, alt, cls = '') => `<td class="${cls}${geaendert(x) ? ' ed' : ''}">${inhalt}${geaendert(x) ? atAlt(alt) : ''}</td>`;
        const ein = (x, typ, extra = '') => `<input type="${typ}" data-id="${id}" data-f="${x}" value="${esc(String(f[x] ?? ''))}" ${extra}>`;
        const hAlt = hatZeiten(e.typ) ? formatHours(entryHours(e) || 0).replace(' h', '') : '';
        const stdGeaendert = (zeit ? formatHours(h) : '') !== (hatZeiten(e.typ) ? formatHours(entryHours(e) || 0) : '');
        return `<tr><td class="st">${esc(atDatum(e.datum))}${e.baustelle ? `<small class="at-bs">${esc(e.baustelle)}</small>` : ''}</td>
          ${zelle('typ', `<select data-id="${id}" data-f="typ">${TYPEN.map((t) => `<option value="${t.id}" ${t.id === f.typ ? 'selected' : ''}>${t.label}</option>`).join('')}</select>`, typLabel(e.typ))}
          ${zeit ? zelle('beginn', ein('beginn', 'time', 'step="300"'), e.beginn, 'num') : '<td class="at-leer">–</td>'}
          ${zeit ? zelle('ende', ein('ende', 'time', 'step="300"'), e.ende, 'num') : '<td class="at-leer">–</td>'}
          ${zeit ? zelle('pause', ein('pause', 'number', 'inputmode="numeric" min="0" step="5" class="at-kurz"'), e.pause, 'num') : '<td class="at-leer">–</td>'}
          <td class="num${stdGeaendert ? ' ed' : ''}"><b>${zeit ? formatHours(h).replace(' h', '') : ''}</b>${stdGeaendert ? atAlt(hAlt) : ''}</td></tr>`;
      }).join('');
      return `<tbody><tr class="at-grp"><td class="st"><b>${esc(p.name)}</b></td><td colspan="4">${esc(p.kategorie || '')}</td><td class="num"><b>${formatHours(summeH).replace(' h', '')}</b></td></tr>${rows}</tbody>`;
    }).join('');
    el.innerHTML = `<div class="at-wrap"><table class="at"><thead><tr><th class="st">Datum / Baustelle</th><th>Art</th><th>Beginn</th><th>Ende</th><th>Pause</th><th>Std.</th></tr></thead>${koerper}</table></div>`;
    const w2 = $('.at-wrap', el);
    if (w2) w2.scrollLeft = sl;
  };

  const tab = $('#lohn-tabelle');
  tab.addEventListener('change', (ev) => {
    const t = ev.target;
    const { id, f } = t.dataset;
    if (!id || !f) return;
    const e = liste.flatMap((p) => p.eintraege).find((x) => x.id === id);
    if (!e) return;
    const neu = { ...(lohnEntwurf.get(id) || {}) };
    const basis = fassung(e);
    for (const x of ['beginn', 'ende', 'pause', 'typ']) if (!(x in neu)) neu[x] = basis[x] ?? '';
    neu[f] = f === 'pause' ? (t.value === '' ? '' : Number(t.value) || 0) : t.value;
    lohnEntwurf.set(id, neu);
    setTimeout(() => {
      const a = document.activeElement;
      const ziel = a?.dataset?.f ? { id: a.dataset.id, f: a.dataset.f } : null;
      zeichnen();
      if (ziel) $(`#lohn-tabelle [data-id="${CSS.escape(ziel.id)}"][data-f="${ziel.f}"]`)?.focus({ preventScroll: true });
    }, 0);
  });

  const speichern = () => {
    if (!lohnEntwurf.size) return false;
    const alle = new Map(liste.flatMap((p) => p.eintraege).map((e) => [e.id, e]));
    const fassungen = [...lohnEntwurf].map(([id, neu]) => ({ original: alle.get(id), neu })).filter((x) => x.original);
    const g = lohnKorrekturSetzen(fassungen, settings.author || '');
    lohnEntwurf = new Map();
    if (g) runSync(false);
    return g;
  };
  $('#lohn-save').onclick = () => {
    const g = speichern();
    zeichnen();
    toast(g ? 'Gespeichert. Beim Mitarbeiter ändert sich nichts.' : 'Nichts geändert.', 3000);
  };
  $('#lohn-pdf').onclick = async () => {
    speichern();
    zeichnen();
    const korrigiert = liste.map((p) => ({ ...p, eintraege: p.eintraege.map((e) => mitLohnKorrektur(e)) }));
    let file;
    try {
      file = new File([await buildStundenAllePdf(ym, korrigiert)], stundenAllePdfName(ym), { type: 'application/pdf' });
    } catch (err) {
      toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
      return;
    }
    await sharePdfFile(file, `Stunden aller Mitarbeiter ${monatLabel(ym)}`, []);
  };
  zeichnen();
}

// ---------- Urlaub ----------
// Kalender mit Kalenderwochen und Feiertagen in Baden-Württemberg. Jeder beantragt hier seinen
// Urlaub; der Administrator genehmigt oder lehnt ab. Abgeglichen wird über urlaub/ im Repo.

let urlaubMonat = today().slice(0, 7);
let urlaubAuswahl = null; // erster angetippter Tag eines neuen Zeitraums
let urlaubGeholt = 0;
let urlaubLaedt = false;
let urlaubNochmal = false;

const ansichtUmschalter = (aktiv) => `<div class="seg${kolonnenSicht ? ' three' : ''}" id="st-ansicht" role="radiogroup" aria-label="Ansicht">
    <button type="button" role="radio" data-ziel="#/stunden" aria-checked="${aktiv === 'stunden'}">Stunden</button>
    ${kolonnenSicht ? `<button type="button" role="radio" data-ziel="#/tagesberichte" aria-checked="${aktiv === 'tagesberichte'}">Tagesberichte</button>` : ''}
    <button type="button" role="radio" data-ziel="#/urlaub" aria-checked="${aktiv === 'urlaub'}">Urlaub${urlaubZahl() ? ` <span class="st-zahl">${urlaubZahl()}</span>` : ''}</button>
  </div>`;
function ansichtUmschalterBinden() {
  $$('#st-ansicht [data-ziel]').forEach((b) => {
    b.onclick = () => { if (location.hash !== b.dataset.ziel) location.replace(b.dataset.ziel); };
  });
}

const sichtbareAntraege = () => {
  const alle = urlaubLokal().antraege;
  return isAdmin() ? alle : alle.filter((a) => a.betrieb || a.ereignis || gehoertZu(a, stundenPerson()));
};

// Zahl am Reiter: für den Administrator offene Anfragen, sonst neue Entscheidungen zum eigenen Urlaub
function urlaubZahl() {
  const d = urlaubLokal();
  if (isAdmin()) return d.antraege.filter((a) => a.status === 'beantragt').length;
  return d.antraege.filter((a) => gehoertZu(a, stundenPerson()) && a.status !== 'beantragt' && d.gesehen[a.id] !== a.status).length;
}
function urlaubBadge() {
  const tab = $('.tabbar a[data-tab="hours"]');
  if (!tab) return;
  const n = urlaubZahl();
  let b = $('.tab-zahl', tab);
  if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'tab-zahl'; tab.appendChild(b); }
  b.textContent = n;
}
window.addEventListener('urlaub-geaendert', () => urlaubBadge());

// Nach dem Abgleich: Mitarbeiter erfahren, ob ihr Urlaub genehmigt wurde; der Administrator
// erfährt von neuen Anfragen.
function urlaubMelden(res, vorher) {
  if (!res) return;
  for (const a of res.neuEntschieden) {
    toast(a.status === 'genehmigt' ? `Dein Urlaub ${zeitraumText(a)} wurde genehmigt.` : `Dein Urlaub ${zeitraumText(a)} wurde abgelehnt.`, 4500);
  }
  if (isAdmin()) {
    const neu = res.antraege.filter((a) => a.status === 'beantragt' && !vorher.has(a.id)).length;
    if (neu) toast(neu === 1 ? 'Neue Urlaubsanfrage.' : `${neu} neue Urlaubsanfragen.`, 4000);
  }
  for (const e of res.neueEreignisse || []) toast(`Neues Ereignis: ${e.name} am ${zeitraumText(e)}`, 4500);
  for (const h of res.hinweise) toast(h, 4500);
}
const offeneIds = () => new Set(urlaubLokal().antraege.filter((a) => a.status === 'beantragt').map((a) => a.id));

async function urlaubHolen({ laut = false } = {}) {
  if (!isConfigured(settings) || !navigator.onLine) {
    if (laut && !navigator.onLine) toast('Kein Netz. Der Antrag geht raus, sobald du wieder online bist.', 3500);
    return;
  }
  // Läuft schon ein Abgleich: danach gleich noch einmal (z. B. für einen eben gestellten Antrag)
  if (urlaubLaedt) { urlaubNochmal = true; return; }
  urlaubLaedt = true;
  const vorher = offeneIds();
  try {
    const res = await urlaubAbgleichen(settings, { alle: isAdmin(), name: stundenPerson()?.name || '' });
    urlaubGeholt = Date.now();
    urlaubMelden(res, vorher);
    await betriebInStunden();
  } catch (err) {
    if (laut) toast(`Urlaub abgleichen: ${err.message}`, 4000);
  } finally {
    urlaubLaedt = false;
  }
  if (urlaubNochmal) { urlaubNochmal = false; urlaubHolen({ laut }); return; }
  urlaubBadge();
  if (location.hash === '#/urlaub' && !document.querySelector('.sheet-backdrop.open')) renderUrlaub();
}

const STATUS_PILL = { beantragt: 'pending', genehmigt: 'ok', abgelehnt: 'error' };

function renderUrlaub() {
  appbar.innerHTML = '<h1>Stunden</h1>';
  const person = stundenPerson();
  if (!person && !isAdmin()) {
    view.innerHTML = `${ansichtUmschalter('urlaub')}<div class="empty">
        <h2>Urlaub</h2>
        <p>Wähle zuerst, wer du bist. Dann kannst du hier deinen Urlaub beantragen.</p>
        <button class="btn primary" id="who-btn">${ICON.people} Mitarbeiter wählen</button></div>`;
    ansichtUmschalterBinden();
    $('#who-btn').onclick = () => chooseStundenPerson();
    return;
  }
  if (Date.now() - urlaubGeholt > 60000) urlaubHolen();
  // Ereignisse (Weihnachtsfeier usw.) stehen nur als Markierung im Kalender und als Liste darunter
  const sichtbar = sichtbareAntraege();
  const ereignisse = sichtbar.filter((a) => a.ereignis);
  const antraege = sichtbar.filter((a) => !a.ereignis);
  // Was hier zu sehen ist, gilt als gesehen (Zahl am Reiter verschwindet)
  const lokal = urlaubLokal();
  let geaendert = false;
  for (const a of antraege) {
    if (!isAdmin() && a.status !== 'beantragt' && lokal.gesehen[a.id] !== a.status) { lokal.gesehen[a.id] = a.status; geaendert = true; }
  }
  if (geaendert) urlaubLokalSpeichern(lokal);

  const ausstehend = new Set(Object.keys(lokal.ausstehend));
  const imKalender = antraege.filter((a) => a.status !== 'abgelehnt' || !isAdmin());
  const amTag = (iso) => imKalender.filter((a) => a.von <= iso && iso <= a.bis);
  const heute = today();
  const wochen = monatsRaster(urlaubMonat);
  // Termine der Ereignisse im sichtbaren Raster (wiederkehrende Ereignisse mehrfach)
  const termine = ereignisse.flatMap((e) => ereignisTermine(e, wochen[0].tage[0].iso, wochen.at(-1).tage[6].iso).map((t) => ({ ...t, e })));
  const ereignisseMonat = ereignisListe(termine.filter((t) => t.von.slice(0, 7) <= urlaubMonat && urlaubMonat <= t.bis.slice(0, 7)));
  const feiertageMonat = [...feiertageBW(Number(urlaubMonat.slice(0, 4))).entries()].filter(([iso]) => iso.startsWith(urlaubMonat));
  const zelle = (t) => {
    const ft = feiertag(t.iso);
    const liste = amTag(t.iso);
    // Wochenenden und Feiertage zählen nicht als Urlaubstag und bleiben, wie sie sind
    const st = ft || istWochenende(t.iso) ? '' : liste.some((a) => a.betrieb) ? 'betrieb' : liste.find((a) => a.status === 'genehmigt') ? 'genehmigt' : liste.find((a) => a.status === 'beantragt') ? 'beantragt' : liste.length ? 'abgelehnt' : '';
    const ev = termine.some((x) => x.von <= t.iso && t.iso <= x.bis);
    const kl = ['uk-tag', t.imMonat ? '' : 'fremd', istWochenende(t.iso) ? 'we' : '', ft ? 'ft' : '', t.iso === heute ? 'heute' : '',
      st ? `u-${st}` : '', ev ? 'ev' : '', urlaubAuswahl === t.iso ? 'auswahl' : ''].filter(Boolean).join(' ');
    const personen = liste.filter((a) => !a.betrieb);
    const namen = isAdmin() && personen.length
      ? `<small>${personen.slice(0, 2).map((a) => initials(a.name)).join(' ')}${personen.length > 2 ? ` +${personen.length - 2}` : ''}</small>` : '';
    return `<button type="button" class="${kl}" data-tag="${t.iso}"${ft ? ` title="${esc(ft)}"` : ''}><b>${t.tag}</b>${namen}</button>`;
  };
  const offen = isAdmin() ? antraege.filter((a) => a.status === 'beantragt') : [];
  const jahr = urlaubMonat.slice(0, 4);
  const liste = antraege.filter((a) => (a.von.startsWith(jahr) || a.bis.startsWith(jahr)) && !(isAdmin() && a.status === 'beantragt'))
    .sort((a, b) => a.von.localeCompare(b.von));
  const karte = (a) => `<button type="button" class="rcard urlaub-karte" data-id="${a.id}">
      <div class="body">
        <div class="title">${a.betrieb ? '<span>Betriebsurlaub</span> · ' : isAdmin() ? `${esc(a.name)} · ` : ''}${zeitraumText(a)}</div>
        <div class="preview"><span>${tageText(a.tage)}</span>${a.notiz ? ` · ${esc(a.notiz)}` : ''}</div>
        <div class="meta"><span class="pill ${STATUS_PILL[a.status]}">${STATUS[a.status]}</span>${ausstehend.has(a.id) ? '<span class="pill local">Noch nicht hochgeladen</span>' : ''}</div>
      </div></button>`;
  const genehmigtTage = antraege.filter((a) => a.status === 'genehmigt' && !isAdmin()).reduce((n, a) => n + urlaubTageImJahr(a, jahr), 0);

  view.innerHTML = `
    ${ansichtUmschalter('urlaub')}
    <div class="month-nav">
      <button class="icon-btn" id="u-prev" aria-label="Vorheriger Monat">${ICON.back}</button>
      <b>${monatLabel(urlaubMonat)}</b>
      <button class="icon-btn" id="u-next" aria-label="Nächster Monat"><span class="flip">${ICON.back}</span></button>
    </div>
    <div class="uk">
      <div class="uk-kopf"><span>KW</span>${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => `<span>${w}</span>`).join('')}</div>
      ${wochen.map((w) => `<div class="uk-woche"><span class="uk-kw">${w.kw}</span>${w.tage.map(zelle).join('')}</div>`).join('')}
    </div>
    <div class="uk-legende">
      <span><i class="u-beantragt"></i>Beantragt</span><span><i class="u-genehmigt"></i>Genehmigt</span><span><i class="u-betrieb"></i>Betriebsurlaub</span><span><i class="ft"></i>Feiertag</span><span><i class="ev"></i>Ereignis</span>
    </div>
    <p class="hint" id="uk-hinweis">${urlaubAuswahl ? 'Jetzt den letzten Urlaubstag antippen.' : 'Ersten Urlaubstag antippen, dann den letzten.'}</p>
    ${feiertageMonat.length ? `<div class="uk-feiertage">${feiertageMonat.map(([iso, name]) =>
      `<div><b>${Number(iso.slice(8))}.${iso.slice(5, 7)}.</b> <span>${esc(name)}</span></div>`).join('')}</div>` : ''}
    ${ereignisseMonat.length ? `<div class="uk-ereignisse">${ereignisseMonat.map(({ e, von, tage }) =>
      `<button type="button" class="uk-ereignis" data-ev="${e.id}" data-von="${von}"><b>${tage}</b> <span>${esc(e.name)}${e.uhrzeit ? ` · ${esc(e.uhrzeit)} Uhr` : ''}${e.ort ? ` · ${esc(e.ort)}` : ''}</span>${e.wiederholung ? ` <small>${WIEDERHOLUNG[e.wiederholung] || ''}</small>` : ''}</button>`).join('')}</div>` : ''}
    ${isAdmin() ? `<button type="button" class="btn soft block" id="betrieb-neu" style="margin-top:10px">${ICON.plus} Betriebsurlaub eintragen</button>
      <button type="button" class="btn soft block" id="ereignis-neu" style="margin-top:8px">${ICON.plus} Ereignis eintragen</button>
      <div class="month"><span>Offene Anfragen</span><span>${offen.length}</span></div>
      ${offen.length ? `<div class="card-list">${offen.map((a) => `<div class="rcard urlaub-anfrage" data-id="${a.id}">
        <div class="body">
          <div class="title">${esc(a.name)}</div>
          <div class="preview">${zeitraumText(a)} · ${tageText(a.tage)}${a.notiz ? ` · ${esc(a.notiz)}` : ''}</div>
          <div class="uk-knoepfe"><button type="button" class="btn ghost" data-ab="${a.id}">Ablehnen</button><button type="button" class="btn primary" data-ok="${a.id}">Genehmigen</button></div>
        </div></div>`).join('')}</div>` : '<p class="hint">Keine offenen Anfragen.</p>'}` : ''}
    <div class="month"><span>${isAdmin() ? `Urlaub ${jahr}` : `Mein Urlaub ${jahr}`}</span><span>${isAdmin() ? '' : tageText(genehmigtTage)}</span></div>
    ${liste.length ? `<div class="card-list">${liste.map(karte).join('')}</div>` : '<p class="hint">Noch kein Urlaub eingetragen.</p>'}
    <button class="fab" id="urlaub-neu">${ICON.plus}<span>Urlaub beantragen</span></button>`;

  ansichtUmschalterBinden();
  $('#u-prev').onclick = () => { urlaubMonat = shiftMonth(urlaubMonat, -1); renderUrlaub(); };
  $('#u-next').onclick = () => { urlaubMonat = shiftMonth(urlaubMonat, 1); renderUrlaub(); };
  $('#urlaub-neu').onclick = () => {
    urlaubAuswahl = null;
    const von = urlaubMonat === heute.slice(0, 7) ? heute : `${urlaubMonat}-01`;
    urlaubBeantragen(von, von);
  };
  $$('.uk-tag').forEach((b) => {
    b.onclick = () => {
      const iso = b.dataset.tag;
      if (!urlaubAuswahl) {
        // Tag mit Urlaub: Antrag(e) zeigen
        const hier = amTag(iso);
        if (hier.length) {
          if (hier.length === 1) urlaubDetails(hier[0]);
          else urlaubTagListe(iso, hier);
          return;
        }
        urlaubAuswahl = iso;
        renderUrlaub();
        return;
      }
      const [von, bis] = [urlaubAuswahl, iso].sort();
      urlaubAuswahl = null;
      renderUrlaub();
      urlaubBeantragen(von, bis);
    };
  });
  const bNeu = $('#betrieb-neu');
  if (bNeu) bNeu.onclick = () => betriebsurlaubEintragen();
  const eNeu = $('#ereignis-neu');
  if (eNeu) eNeu.onclick = () => ereignisEintragen();
  $$('.uk-ereignis').forEach((b) => { b.onclick = () => ereignisDetails(ereignisse.find((e) => e.id === b.dataset.ev), b.dataset.von); });
  $$('.urlaub-karte').forEach((b) => { b.onclick = () => urlaubDetails(antraege.find((a) => a.id === b.dataset.id)); });
  $$('[data-ok]').forEach((b) => { b.onclick = () => urlaubEntscheiden(antraege.find((a) => a.id === b.dataset.ok), 'genehmigt'); });
  $$('[data-ab]').forEach((b) => { b.onclick = () => urlaubDetails(antraege.find((a) => a.id === b.dataset.ab), { ablehnen: true }); });
  $$('.urlaub-anfrage .body').forEach((el) => {
    el.onclick = (e) => { if (!e.target.closest('button')) urlaubDetails(antraege.find((a) => a.id === el.parentElement.dataset.id)); };
  });
  urlaubBadge();
}

const tageText = (n) => (n === 1 ? '1 Arbeitstag' : `${n} Arbeitstage`);
// Arbeitstage eines Antrags, die in einem Jahr liegen (Urlaub über Silvester)
function urlaubTageImJahr(a, jahr) {
  return arbeitstage(a.von < `${jahr}-01-01` ? `${jahr}-01-01` : a.von, a.bis > `${jahr}-12-31` ? `${jahr}-12-31` : a.bis);
}

function urlaubTagListe(iso, liste) {
  const { sheet, close } = openSheet(`
    <h2>${formatDate(iso)}</h2>
    <div class="card-list">${liste.map((a) => `<button type="button" class="rcard" data-id="${a.id}"><div class="body">
      <div class="title">${esc(a.name)}</div><div class="preview">${zeitraumText(a)}</div>
      <div class="meta"><span class="pill ${STATUS_PILL[a.status]}">${STATUS[a.status]}</span></div></div></button>`).join('')}</div>`);
  $$('.rcard', sheet).forEach((b) => { b.onclick = () => { close(); urlaubDetails(liste.find((a) => a.id === b.dataset.id)); }; });
}

function urlaubBeantragen(von, bis) {
  const person = stundenPerson();
  if (!person) { toast('Bitte zuerst unter Stunden wählen, wer du bist.', 3500); return; }
  const { sheet, close } = openSheet(`
    <h2>Urlaub beantragen</h2>
    <p class="hint" style="margin-top:0">${esc(person.name)}</p>
    <div class="row">
      <label class="field"><span>Von</span><input type="date" id="u-von" value="${von}"></label>
      <label class="field"><span>Bis</span><input type="date" id="u-bis" value="${bis}"></label>
    </div>
    <div class="crew-sum"><div class="kv total" style="border:0;margin:0;padding-top:4px"><span>Urlaubstage</span><b id="u-tage"></b></div></div>
    <p class="hint" id="u-ft"></p>
    <label class="field"><span>Notiz</span><input type="text" id="u-notiz" placeholder="optional"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="u-abbrechen">Abbrechen</button>
      <button type="button" class="btn primary" id="u-ok">Beantragen</button>
    </div>`);
  const zeigen = () => {
    const v = $('#u-von', sheet).value;
    const b = $('#u-bis', sheet).value;
    $('#u-tage', sheet).textContent = tageText(arbeitstageOhneBetrieb(v, b));
    const ft = [];
    for (let s = v; v && b && s <= b && ft.length < 6; s = plusTage(s, 1)) if (feiertag(s)) ft.push(`${feiertag(s)} (${Number(s.slice(8))}.${s.slice(5, 7)}.)`);
    $('#u-ft', sheet).textContent = ft.length ? `Feiertage zählen nicht mit: ${ft.join(', ')}` : '';
  };
  $('#u-von', sheet).onchange = () => {
    if ($('#u-bis', sheet).value < $('#u-von', sheet).value) $('#u-bis', sheet).value = $('#u-von', sheet).value;
    zeigen();
  };
  $('#u-bis', sheet).onchange = zeigen;
  zeigen();
  $('#u-abbrechen', sheet).onclick = close;
  $('#u-ok', sheet).onclick = () => {
    const v = $('#u-von', sheet).value;
    const b = $('#u-bis', sheet).value;
    if (!v || !b) { toast('Bitte Von und Bis wählen.'); return; }
    if (b < v) { toast('Bis darf nicht vor Von liegen.'); return; }
    const tage = arbeitstageOhneBetrieb(v, b);
    if (!tage) { toast(arbeitstage(v, b) ? 'In diesem Zeitraum ist schon Betriebsurlaub.' : 'In diesem Zeitraum liegt kein Arbeitstag.', 3500); return; }
    const doppelt = urlaubLokal().antraege.some((a) => gehoertZu(a, person) && a.status !== 'abgelehnt' && a.von <= b && v <= a.bis);
    if (doppelt) { toast('Für diese Tage gibt es schon einen Urlaubsantrag.', 3500); return; }
    antragMerken(neuerAntrag({
      personId: person.personId || null, name: person.name, von: v, bis: b, tage, notiz: $('#u-notiz', sheet).value.trim(),
    }), 'neu');
    close();
    urlaubMonat = v.slice(0, 7);
    toast(isConfigured(settings) && navigator.onLine ? 'Urlaub beantragt.' : 'Urlaub beantragt. Er wird verschickt, sobald du online bist.', 3500);
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

function urlaubDetails(a, { ablehnen = false } = {}) {
  if (!a) return;
  if (a.betrieb) { betriebsurlaubDetails(a); return; }
  if (a.ereignis) { ereignisDetails(a); return; }
  const eigen = gehoertZu(a, stundenPerson());
  const entschieden = a.status !== 'beantragt'
    ? `<div class="kv"><span>${a.status === 'genehmigt' ? 'Genehmigt' : 'Abgelehnt'}</span><b>${esc(a.entschiedenVon || '')}${a.entschiedenAm ? ` · ${formatDate(new Date(a.entschiedenAm).toISOString().slice(0, 10))}` : ''}</b></div>` : '';
  const { sheet, close } = openSheet(`
    <h2>Urlaub</h2>
    <div class="kv"><span>Mitarbeiter</span><b>${esc(a.name)}</b></div>
    <div class="kv"><span>Zeitraum</span><b>${zeitraumText(a)}</b></div>
    <div class="kv"><span>Urlaubstage</span><b>${tageText(a.tage)}</b></div>
    ${a.notiz ? `<div class="kv"><span>Notiz</span><b>${esc(a.notiz)}</b></div>` : ''}
    <div class="kv"><span>Stand</span><b><span class="pill ${STATUS_PILL[a.status]}">${STATUS[a.status]}</span></b></div>
    ${entschieden}
    ${a.grund ? `<div class="kv"><span>Grund</span><b>${esc(a.grund)}</b></div>` : ''}
    ${isAdmin() && a.status === 'beantragt' ? `
      <label class="field" style="margin-top:12px"><span>Grund bei Ablehnung</span><input type="text" id="u-grund" placeholder="optional"></label>
      <div class="row sheet-actions">
        <button type="button" class="btn ghost" id="u-nein">Ablehnen</button>
        <button type="button" class="btn primary" id="u-ja">Genehmigen</button>
      </div>` : ''}
    ${!isAdmin() && eigen && a.status === 'beantragt' ? `<button type="button" class="btn danger del" id="u-zurueck" style="margin-top:14px">${ICON.trash} Antrag zurückziehen</button>` : ''}
    ${isAdmin() ? `<button type="button" class="btn danger del" id="u-weg" style="margin-top:14px">${ICON.trash} Antrag löschen</button>` : ''}`);
  if (ablehnen) setTimeout(() => $('#u-grund', sheet)?.focus(), 250);
  const ja = $('#u-ja', sheet);
  if (ja) ja.onclick = () => { close(); urlaubEntscheiden(a, 'genehmigt'); };
  const nein = $('#u-nein', sheet);
  if (nein) nein.onclick = () => { const grund = $('#u-grund', sheet).value.trim(); close(); urlaubEntscheiden(a, 'abgelehnt', grund); };
  const zurueck = $('#u-zurueck', sheet);
  if (zurueck) zurueck.onclick = () => {
    if (!confirm('Urlaubsantrag zurückziehen?')) return;
    antragMerken(a, 'loeschen');
    close();
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
  const weg = $('#u-weg', sheet);
  if (weg) weg.onclick = () => {
    if (!confirm(a.status === 'genehmigt'
      ? `Urlaub von ${a.name} (${zeitraumText(a)}) löschen? Die Urlaubstage verschwinden auch aus dem Stundennachweis.`
      : `Urlaub von ${a.name} (${zeitraumText(a)}) löschen?`)) return;
    antragMerken(a, 'loeschen');
    if (a.status === 'genehmigt') urlaubAusStunden(a);
    close();
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

async function urlaubEntscheiden(a, status, grund = '') {
  if (!a) return;
  antragMerken({ ...a, status, grund, entschiedenVon: settings.author || 'Administrator', entschiedenAm: Date.now(), updatedAt: Date.now() }, 'aendern');
  if (status === 'genehmigt') await urlaubInStunden(a);
  toast(status === 'genehmigt' ? `Urlaub von ${a.name} genehmigt und in den Stundennachweis eingetragen.` : `Urlaub von ${a.name} abgelehnt.`, 3500);
  renderUrlaub();
  urlaubHolen({ laut: true });
}

// Genehmigter Urlaub landet im Stundennachweis des Mitarbeiters: ein Eintrag „Urlaub“ pro
// Arbeitstag. Die Kennung hängt am Antrag und am Tag, so entsteht nichts doppelt.
const urlaubStundeId = (a, iso) => `urlaub-${a.id}-${iso}`;
async function urlaubInStunden(a) {
  const vorhanden = new Set((await db.allStunden()).map((e) => e.id));
  const betrieb = urlaubLokal().antraege.filter((b) => b.betrieb);
  for (let iso = a.von; iso <= a.bis; iso = plusTage(iso, 1)) {
    if (istWochenende(iso) || feiertag(iso) || vorhanden.has(urlaubStundeId(a, iso))) continue;
    if (betrieb.some((b) => b.von <= iso && iso <= b.bis)) continue;
    await db.putStunde(newStunde({
      id: urlaubStundeId(a, iso), personId: a.personId || null, name: a.name, datum: iso, typ: 'urlaub', notiz: 'Urlaub (genehmigt)',
    }));
  }
  stundenHochladen();
}
async function urlaubAusStunden(a) {
  for (let iso = a.von; iso <= a.bis; iso = plusTage(iso, 1)) {
    if (istWochenende(iso) || feiertag(iso)) continue;
    await db.deleteStunde({ id: urlaubStundeId(a, iso), personId: a.personId || null, name: a.name, datum: iso });
  }
  stundenHochladen();
}
// ---------- Betriebsurlaub ----------
// Der Administrator trägt ihn für alle ein. Jedes Handy schreibt ihn einmal in den
// Stundennachweis der gewählten Person (löscht jemand einen Tag wieder, kommt er nicht zurück).
// Wird der Betriebsurlaub gelöscht, verschwinden seine Tage auf jedem Handy beim nächsten Abgleich.

const BETRIEB_KEY = 'tagesberichte.betriebEingetragen';

function betriebsurlaubEintragen() {
  const heute = today();
  const von = urlaubMonat === heute.slice(0, 7) ? heute : `${urlaubMonat}-01`;
  const { sheet, close } = openSheet(`
    <h2>Betriebsurlaub eintragen</h2>
    <p class="hint" style="margin-top:0">Gilt für alle Mitarbeiter und steht bei allen im Urlaubskalender und im Stundennachweis.</p>
    <div class="row">
      <label class="field"><span>Von</span><input type="date" id="b-von" value="${von}"></label>
      <label class="field"><span>Bis</span><input type="date" id="b-bis" value="${von}"></label>
    </div>
    <div class="crew-sum"><div class="kv total" style="border:0;margin:0;padding-top:4px"><span>Urlaubstage</span><b id="b-tage"></b></div></div>
    <label class="field"><span>Notiz</span><input type="text" id="b-notiz" placeholder="z. B. Weihnachten"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="b-abbrechen">Abbrechen</button>
      <button type="button" class="btn primary" id="b-ok">Eintragen</button>
    </div>`);
  const zeigen = () => { $('#b-tage', sheet).textContent = tageText(arbeitstage($('#b-von', sheet).value, $('#b-bis', sheet).value)); };
  $('#b-von', sheet).onchange = () => {
    if ($('#b-bis', sheet).value < $('#b-von', sheet).value) $('#b-bis', sheet).value = $('#b-von', sheet).value;
    zeigen();
  };
  $('#b-bis', sheet).onchange = zeigen;
  zeigen();
  $('#b-abbrechen', sheet).onclick = close;
  $('#b-ok', sheet).onclick = async () => {
    const v = $('#b-von', sheet).value;
    const b = $('#b-bis', sheet).value;
    if (!v || !b) { toast('Bitte Von und Bis wählen.'); return; }
    if (b < v) { toast('Bis darf nicht vor Von liegen.'); return; }
    const tage = arbeitstage(v, b);
    if (!tage) { toast('In diesem Zeitraum liegt kein Arbeitstag.', 3500); return; }
    if (urlaubLokal().antraege.some((a) => a.betrieb && a.von <= b && v <= a.bis)) { toast('Für diese Tage gibt es schon Betriebsurlaub.', 3500); return; }
    const jetzt = Date.now();
    antragMerken(neuerAntrag({
      betrieb: true, name: 'Betriebsurlaub', von: v, bis: b, tage, notiz: $('#b-notiz', sheet).value.trim(),
      status: 'genehmigt', entschiedenVon: settings.author || 'Administrator', entschiedenAm: jetzt,
    }), 'neu');
    close();
    urlaubMonat = v.slice(0, 7);
    await betriebInStunden();
    toast('Betriebsurlaub eingetragen.', 3000);
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

function betriebsurlaubDetails(a) {
  const { sheet, close } = openSheet(`
    <h2>Betriebsurlaub</h2>
    <div class="kv"><span>Zeitraum</span><b>${zeitraumText(a)}</b></div>
    <div class="kv"><span>Urlaubstage</span><b>${tageText(a.tage)}</b></div>
    ${a.notiz ? `<div class="kv"><span>Notiz</span><b>${esc(a.notiz)}</b></div>` : ''}
    <p class="hint">Gilt für alle Mitarbeiter.</p>
    ${isAdmin() ? `<button type="button" class="btn danger del" id="b-weg" style="margin-top:14px">${ICON.trash} Betriebsurlaub löschen</button>` : ''}`);
  const weg = $('#b-weg', sheet);
  if (weg) weg.onclick = async () => {
    if (!confirm(`Betriebsurlaub ${zeitraumText(a)} löschen? Die Tage verschwinden auch aus den Stundennachweisen.`)) return;
    antragMerken(a, 'loeschen');
    close();
    await betriebInStunden();
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

// ---------- Ereignisse ----------
// Weihnachtsfeier, Betriebsausflug usw.: der Administrator trägt sie ein, alle sehen sie im
// Urlaubskalender. Sie zählen nicht als Urlaub und stehen nicht im Stundennachweis.
// Repo: urlaub/<JJJJ>_ereignis_<id>.json

const ereignisTage = (e) => {
  const f = (s) => `${Number(s.slice(8))}.${s.slice(5, 7)}.`;
  return e.von === e.bis ? f(e.von) : `${f(e.von)}–${f(e.bis)}`;
};
const WOCHENTAG_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// Liste unter dem Kalender: tägliche und wöchentliche Ereignisse nur einmal pro Monat
// (mit „Mo–Fr“ bzw. dem Wochentag), alle anderen Termine einzeln mit Datum
function ereignisListe(termine) {
  const liste = [];
  const schon = new Set();
  for (const t of [...termine].sort((a, b) => a.von.localeCompare(b.von))) {
    const art = t.e.wiederholung;
    if (art === 'taeglich' || art === 'woechentlich') {
      if (schon.has(t.e.id)) continue;
      schon.add(t.e.id);
      liste.push({ ...t, tage: art === 'taeglich' ? 'Mo–Fr' : WOCHENTAG_KURZ[new Date(`${t.von}T12:00:00`).getDay()] });
    } else liste.push({ ...t, tage: ereignisTage(t) });
  }
  return liste;
}

function ereignisEintragen(alt = null) {
  const heute = today();
  const von = alt?.von || (urlaubMonat === heute.slice(0, 7) ? heute : `${urlaubMonat}-01`);
  const { sheet, close } = openSheet(`
    <h2>${alt ? 'Ereignis ändern' : 'Ereignis eintragen'}</h2>
    <p class="hint" style="margin-top:0">Steht bei allen Mitarbeitern im Urlaubskalender. Zählt nicht als Urlaub.</p>
    <label class="field"><span>Bezeichnung</span><input type="text" id="e-name" value="${esc(alt?.name || '')}" placeholder="z. B. Weihnachtsfeier"></label>
    <div class="row">
      <label class="field"><span>Von</span><input type="date" id="e-von" value="${von}"></label>
      <label class="field"><span>Bis</span><input type="date" id="e-bis" value="${alt?.bis || von}"></label>
    </div>
    <div class="row">
      <label class="field"><span>Uhrzeit</span><input type="time" id="e-zeit" step="300" value="${esc(alt?.uhrzeit || '')}"></label>
      <label class="field"><span>Ort</span><input type="text" id="e-ort" value="${esc(alt?.ort || '')}" placeholder="optional"></label>
    </div>
    <label class="field"><span>Notiz</span><input type="text" id="e-notiz" value="${esc(alt?.notiz || '')}" placeholder="optional"></label>
    <div class="row">
      <label class="field"><span>Wiederholung</span><select id="e-wdh">${Object.entries(WIEDERHOLUNG).map(([k, n]) =>
        `<option value="${k}"${(alt?.wiederholung || '') === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field" id="e-wdh-bis-feld"><span>Wiederholen bis</span><input type="date" id="e-wdh-bis" value="${esc(alt?.wiederholungBis || '')}"></label>
    </div>
    <p class="hint" id="e-wdh-hinweis"></p>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="e-abbrechen">Abbrechen</button>
      <button type="button" class="btn primary" id="e-ok">${alt ? 'Speichern' : 'Eintragen'}</button>
    </div>`);
  $('#e-von', sheet).onchange = () => {
    if ($('#e-bis', sheet).value < $('#e-von', sheet).value) $('#e-bis', sheet).value = $('#e-von', sheet).value;
  };
  const wdhZeigen = () => {
    const art = $('#e-wdh', sheet).value;
    $('#e-wdh-bis-feld', sheet).style.visibility = art ? '' : 'hidden';
    $('#e-wdh-hinweis', sheet).textContent = art ? 'Ohne Datum bei „Wiederholen bis“ wiederholt es sich ohne Ende.' : '';
  };
  $('#e-wdh', sheet).onchange = wdhZeigen;
  wdhZeigen();
  if (!alt) setTimeout(() => $('#e-name', sheet)?.focus(), 250);
  $('#e-abbrechen', sheet).onclick = close;
  $('#e-ok', sheet).onclick = () => {
    const name = $('#e-name', sheet).value.trim();
    const v = $('#e-von', sheet).value;
    const b = $('#e-bis', sheet).value;
    if (!name) { toast('Bitte eine Bezeichnung eingeben.'); return; }
    if (!v || !b) { toast('Bitte Von und Bis wählen.'); return; }
    if (b < v) { toast('Bis darf nicht vor Von liegen.'); return; }
    const wiederholung = $('#e-wdh', sheet).value;
    const wiederholungBis = wiederholung ? $('#e-wdh-bis', sheet).value : '';
    if (wiederholungBis && wiederholungBis < v) { toast('„Wiederholen bis“ darf nicht vor Von liegen.', 3500); return; }
    const felder = {
      name, von: v, bis: b, uhrzeit: $('#e-zeit', sheet).value, ort: $('#e-ort', sheet).value.trim(), notiz: $('#e-notiz', sheet).value.trim(),
      wiederholung, wiederholungBis,
    };
    if (alt) antragMerken({ ...alt, ...felder, updatedAt: Date.now() }, 'aendern');
    else {
      antragMerken(neuerAntrag({
        ereignis: true, ...felder, tage: 0, status: 'genehmigt', entschiedenVon: settings.author || 'Administrator', entschiedenAm: Date.now(),
      }), 'neu');
    }
    close();
    urlaubMonat = v.slice(0, 7);
    toast(alt ? 'Ereignis geändert.' : 'Ereignis eingetragen.', 3000);
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

function ereignisDetails(a, terminVon = '') {
  if (!a) return;
  // bei wiederkehrenden Ereignissen den angetippten Termin zeigen
  const termin = a.wiederholung && terminVon ? ereignisTermine(a, terminVon, terminVon)[0] : null;
  const { sheet, close } = openSheet(`
    <h2>${esc(a.name)}</h2>
    <div class="kv"><span>Datum</span><b>${zeitraumText(termin || a)}</b></div>
    ${a.wiederholung ? `<div class="kv"><span>Wiederholung</span><b>${WIEDERHOLUNG[a.wiederholung] || ''}</b></div>
      <div class="kv"><span>Erster Termin</span><b>${zeitraumText(a)}</b></div>
      ${a.wiederholungBis ? `<div class="kv"><span>Wiederholen bis</span><b>${formatDate(a.wiederholungBis)}</b></div>` : ''}` : ''}
    ${a.uhrzeit ? `<div class="kv"><span>Uhrzeit</span><b>${esc(a.uhrzeit)} Uhr</b></div>` : ''}
    ${a.ort ? `<div class="kv"><span>Ort</span><b>${esc(a.ort)}</b></div>` : ''}
    ${a.notiz ? `<div class="kv"><span>Notiz</span><b>${esc(a.notiz)}</b></div>` : ''}
    <p class="hint">Gilt für alle Mitarbeiter.</p>
    ${isAdmin() ? `<div class="row sheet-actions">
        <button type="button" class="btn danger" id="e-weg">${ICON.trash} Löschen</button>
        <button type="button" class="btn primary" id="e-aendern">Ändern</button>
      </div>` : ''}`);
  const aendern = $('#e-aendern', sheet);
  if (aendern) aendern.onclick = () => { close(); ereignisEintragen(a); };
  const weg = $('#e-weg', sheet);
  if (weg) weg.onclick = () => {
    if (!confirm(a.wiederholung ? `Ereignis „${a.name}“ mit allen Wiederholungen löschen?` : `Ereignis „${a.name}“ (${zeitraumText(a)}) löschen?`)) return;
    antragMerken(a, 'loeschen');
    close();
    renderUrlaub();
    urlaubHolen({ laut: true });
  };
}

// Stundennachweis der gewählten Person an den Betriebsurlaub anpassen
async function betriebInStunden() {
  const person = stundenPerson();
  const betrieb = urlaubLokal().antraege.filter((a) => a.betrieb);
  const ids = new Set(betrieb.map((a) => a.id));
  const alle = await db.allStunden();
  let geaendert = false;
  // Tage eines gelöschten Betriebsurlaubs entfernen
  for (const e of alle) {
    if (e.betriebsurlaub && !ids.has(e.betriebsurlaub)) { await db.deleteStunde(e); geaendert = true; }
  }
  if (person) {
    let eingetragen = {};
    try { eingetragen = JSON.parse(localStorage.getItem(BETRIEB_KEY)) || {}; } catch { /* leer */ }
    const wer = slug(person.name) || 'person';
    const gleich = (e) => (person.personId && e.personId ? e.personId === person.personId : slug(e.name) === wer);
    for (const a of betrieb) {
      const merk = `${a.id}|${wer}`;
      if (eingetragen[merk]) continue;
      for (let iso = a.von; iso <= a.bis; iso = plusTage(iso, 1)) {
        if (istWochenende(iso) || feiertag(iso)) continue;
        // Urlaub, der an diesem Tag schon eingetragen ist, nicht doppelt
        if (alle.some((e) => e.datum === iso && e.typ === 'urlaub' && gleich(e))) continue;
        await db.putStunde(newStunde({
          id: `betrieb-${a.id}-${iso}-${wer}`, personId: person.personId || null, name: person.name, datum: iso,
          typ: 'urlaub', notiz: a.notiz ? `Betriebsurlaub (${a.notiz})` : 'Betriebsurlaub', betriebsurlaub: a.id,
        }));
        geaendert = true;
      }
      eingetragen[merk] = true;
    }
    for (const k of Object.keys(eingetragen)) if (!ids.has(k.split('|')[0])) delete eingetragen[k];
    try { localStorage.setItem(BETRIEB_KEY, JSON.stringify(eingetragen)); } catch { /* ohne Speicher */ }
  }
  if (geaendert) stundenHochladen();
}

function stundenHochladen() {
  stundenRemoteCache.clear();
  if (isConfigured(settings) && navigator.onLine) syncStunden(settings).catch(() => {});
}

async function chooseStundenPerson() {
  const people = (await db.allPeople()).filter((p) => !p.archived);
  const cur = stundenPerson();
  const { sheet, close } = openSheet(`
    <h2>Für wen sind die Stunden?</h2>
    <div class="pick-list">${sortCrew(people).map((p) => `<button type="button" class="pick ${cur?.personId === p.id ? 'current' : ''}" data-id="${p.id}">
      <div class="avatar">${initials(p.name)}</div><span><b>${esc(p.name)}</b><small>${esc(kategorieOf(p))}</small></span></button>`).join('')}</div>
    ${people.length ? '<div class="sheet-or">oder</div>' : ''}
    <label class="field"><span>Name eingeben</span><input type="text" id="who-name" placeholder="Vor- und Nachname" value="${cur && !cur.personId ? esc(cur.name) : ''}"></label>
    <button type="button" class="btn primary block" id="who-ok">Übernehmen</button>`);
  const set = (p) => {
    settings.stundenPerson = p;
    db.saveSettings(settings);
    close();
    urlaubGeholt = 0;
    if (location.hash === '#/urlaub') renderUrlaub(); else renderStunden();
  };
  $$('.pick', sheet).forEach((b) => {
    b.onclick = () => { const p = people.find((x) => x.id === b.dataset.id); set({ personId: p.id, name: p.name }); };
  });
  $('#who-ok', sheet).onclick = () => {
    const name = $('#who-name', sheet).value.trim();
    if (!name) { toast('Bitte einen Namen eingeben oder eine Person antippen.'); return; }
    const match = people.find((p) => p.name.toLowerCase() === name.toLowerCase());
    set(match ? { personId: match.id, name: match.name } : { personId: null, name });
  };
}

// Uhrzeit-Feld (Uhr des Handys mit Stunden- und Minuten-Rad). Die Minuten werden auf 5er-Schritte
// gerundet: step="300" zeigt sie auf Android/PC gleich so, das iPhone kennt keine Schritte im Rad.
function zeitWahlHtml(id, wert, k = '') {
  return `<input type="time" step="300" class="zeitwahl"${id ? ` id="${id}"` : ''}${k ? ` data-k="${k}"` : ''} value="${esc(wert || '')}">`;
}

const aufFuenf = (v) => {
  const t = /^(\d{1,2}):(\d{2})/.exec(v || '');
  if (!t) return '';
  const min = Math.min(23 * 60 + 55, Math.round((Number(t[1]) * 60 + Number(t[2])) / 5) * 5);
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};

function zeitWahlBinden(inp, aendern) {
  inp.oninput = () => aendern(inp.value);
  inp.onchange = () => {
    const v = aufFuenf(inp.value);
    if (v !== inp.value) inp.value = v;
    aendern(v);
  };
}

// Büro-Mitarbeiter (Kategorie Büro in der Personal-Liste): Arbeitsstätte ist voreingestellt
// das Büro, die Art der Arbeit ist immer „Büro“.
const BUERO = 'Büro';

async function istBueroPerson(person) {
  if (!person?.name) return false;
  const leute = await db.allPeople();
  const p = leute.find((x) => person.personId && x.id === person.personId)
    || leute.find((x) => namensSchluessel(x.name) === namensSchluessel(person.name));
  return Boolean(p) && kategorieOf(p) === BUERO;
}

function openStundeEditor(e, isNew, buero = false, { nurAbwesenheit = false } = {}) {
  const origMonth = isNew ? null : { ...e };
  const { sheet, close } = openSheet(`
    <h2>${isNew ? (nurAbwesenheit ? 'Abwesenheit eintragen' : 'Stunden eintragen') : 'Eintrag bearbeiten'}</h2>
    ${nurAbwesenheit ? '<p class="hint" style="margin:-6px 0 12px">Arbeitsstunden entstehen aus dem Tagesbericht.</p>' : ''}
    <label class="field"><span>Datum</span><input type="date" id="st-datum" value="${esc(e.datum)}"></label>
    <div class="chips" id="st-typ" style="margin-bottom:14px">${TYPEN.filter((t) => !nurAbwesenheit || t.id !== 'arbeit').map((t) =>
      `<button type="button" class="chip" data-typ="${t.id}" aria-pressed="${e.typ === t.id}">${t.label}</button>`).join('')}</div>
    <div id="st-zeit">
      <div class="field"><span>Baustelle</span><button type="button" class="site-pick" id="st-site"></button></div>
      <div class="field"><span>Art der Arbeit</span>${buero
        ? `<input type="text" value="${BUERO}" readonly>`
        : gewerkeHtml(e, 'st-gw')}</div>
      <div class="row three">
        <div class="field"><span>Beginn</span>${zeitWahlHtml('st-beginn', e.beginn)}</div>
        <div class="field"><span>Ende</span>${zeitWahlHtml('st-ende', e.ende)}</div>
        <label class="field"><span>Pause</span><input type="number" inputmode="numeric" min="0" step="5" id="st-pause" value="${esc(e.pause)}" placeholder="Min."></label>
      </div>
      <div class="crew-sum"><div class="kv total" style="border:0;margin:0;padding-top:4px"><span>Arbeitszeit</span><b id="st-h"></b></div></div>
    </div>
    <label class="field"><span>Notiz</span><input type="text" id="st-notiz" value="${esc(e.notiz)}" placeholder="optional, z. B. Fahrzeit, Überstunden"></label>
    <div class="row sheet-actions">
      <button type="button" class="btn ghost" id="st-cancel">Abbrechen</button>
      <button type="button" class="btn primary" id="st-save">Speichern</button>
    </div>
    ${isNew ? '' : `<button type="button" class="btn danger del" id="st-del" style="margin-top:10px">${ICON.trash} Eintrag löschen</button>`}`);

  const drawSite = () => {
    $('#st-site', sheet).innerHTML = e.baustelle
      ? `${ICON.pin}<span><b>${esc(e.baustelle)}</b></span><em>Ändern</em>`
      : `${ICON.pin}<span><b class="muted">Baustelle wählen</b><small>${e.typ === 'arbeit' ? 'Pflicht' : 'optional'}</small></span>`;
  };
  const drawHours = () => {
    $('#st-h', sheet).textContent = formatHours(entryHours(e));
  };
  const drawTyp = () => {
    $$('#st-typ .chip', sheet).forEach((c) => c.setAttribute('aria-pressed', c.dataset.typ === e.typ));
    $('#st-zeit', sheet).hidden = !hatZeiten(e.typ);
    drawSite();
  };
  drawSite();
  drawHours();
  drawTyp();

  $('#st-datum', sheet).onchange = (ev) => { e.datum = ev.target.value; };
  $$('#st-typ .chip', sheet).forEach((c) => { c.onclick = () => {
    e.typ = c.dataset.typ;
    if (buero && e.typ === 'arbeit' && !e.baustelle) e.baustelle = BUERO;
    drawTyp();
  }; });
  $('#st-site', sheet).onclick = () => openSitePicker(e.baustelleId, (site) => {
    e.baustelleId = site.id;
    e.baustelle = site.name;
    drawSite();
  }, e.baustelleId ? '' : e.baustelle);
  gewerkeBinden(e, $('#st-gw', sheet), () => {});
  for (const k of ['beginn', 'ende']) zeitWahlBinden($(`#st-${k}`, sheet), (v) => { e[k] = v; drawHours(); });
  $('#st-pause', sheet).oninput = (ev) => { e.pause = ev.target.value === '' ? '' : Number(ev.target.value); drawHours(); };
  $('#st-notiz', sheet).oninput = (ev) => { e.notiz = ev.target.value; };
  $('#st-cancel', sheet).onclick = close;
  $('#st-save', sheet).onclick = async () => {
    // Pflichtangaben wie beim Rapport
    if (!e.datum) { toast('Bitte ein Datum wählen.'); return; }
    if (buero && e.typ === 'arbeit') Object.assign(e, { gewerke: [], gewerkFrei: BUERO });
    if (!e.typ) { toast('Bitte Arbeit, Urlaub, Krank, Feiertag oder Berufsschule wählen.', 3500); return; }
    if (e.typ === 'arbeit' && !e.baustelle) { toast('Bitte eine Baustelle wählen.'); return; }
    if (e.typ === 'arbeit' && !(e.gewerke || []).length && !(e.gewerkFrei || '').trim()) { toast('Bitte die Art der Arbeit eintragen.'); return; }
    if (hatZeiten(e.typ) && (!e.beginn || !e.ende)) { toast('Bitte Beginn und Ende eintragen.'); return; }
    // Pause ist erst Pflicht, wenn zwischen Beginn und Ende mehr als 6 Stunden liegen.
    const ohnePause = e.pause === '' || e.pause == null;
    if (hatZeiten(e.typ) && ohnePause) {
      if (entryHours({ ...e, pause: 0 }) > 6) { toast('Mehr als 6 Stunden: Bitte die Pause eintragen.', 3500); return; }
      e.pause = 0;
    }
    if (!hatZeiten(e.typ)) Object.assign(e, { beginn: '', ende: '', pause: '', baustelleId: null, baustelle: '', gewerke: [], gewerkFrei: '' });
    await db.putStunde(e);
    if (origMonth && origMonth.datum.slice(0, 7) !== e.datum.slice(0, 7)) db.markStundenDirty(origMonth);
    stundenMonat = e.datum.slice(0, 7);
    close();
    toast('Gespeichert.');
    renderStunden();
  };
  const del = $('#st-del', sheet);
  if (del) del.onclick = async () => {
    if (!confirm('Eintrag löschen?')) return;
    await db.deleteStunde(e);
    close();
    renderStunden();
  };
}

async function shareStundenPdf(name, ym, entries) {
  toast('PDF wird erstellt …', 6000);
  let file;
  try {
    file = new File([await buildStundenPdf(name, ym, entries)], stundenPdfName(name, ym), { type: 'application/pdf' });
  } catch (err) {
    toast(`PDF konnte nicht erstellt werden: ${err.message}`, 4000);
    return;
  }
  hideToast();
  await sharePdfFile(file, `Stundennachweis ${monatLabel(ym)} – ${name}`, []);
}

// ---------- Einstellungen ----------

async function renderSettings() {
  atTag = ''; atZurueck = '';
  appbar.innerHTML = '<h1>Einstellungen</h1>';
  const s = settings;
  view.innerHTML = `
    <a class="scard" href="#/personal" style="margin-bottom:12px">
      <div class="sicon">${ICON.people}</div>
      <div class="body"><div class="title">Personal verwalten</div><div class="meta">Leute anlegen, die im Bericht ausgewählt werden</div></div>
      ${ICON.chevron}</a>

    <section class="section">
      <h2>Allgemein</h2>
      <label class="field"><span>Dein Name (steht im Bericht)</span><input type="text" data-set="author" value="${esc(s.author)}" placeholder="z. B. Tomek"></label>
      <label class="field"><span>Sprache</span><select id="lang-select" data-roh>
        ${SPRACHEN.map((l) => `<option value="${l.id}" ${(s.lang || 'de') === l.id ? 'selected' : ''}>${l.flagge} ${l.name}</option>`).join('')}
      </select></label>
      <div class="field"><span>Ansicht</span>
        <div class="seg seg3" id="ansicht-seg" role="radiogroup" aria-label="Ansicht">${ANSICHTEN.map((x) =>
          `<button type="button" role="radio" data-ansicht="${x.id}" aria-checked="${(s.ansicht || 'auto') === x.id}">${x.label}</button>`).join('')}</div>
      </div>
      <div class="toggle" style="margin:4px 0 0">
        <span><b>Wetter automatisch eintragen</b><small>Bei neuen Berichten über den Standort des Handys</small></span>
        <label class="switch"><input type="checkbox" data-set="wetterAuto" ${s.wetterAuto !== false ? 'checked' : ''}><i></i></label>
      </div>
    </section>

    <section class="section">
      <h2>Sync ins GitHub-Repo <span class="h-right" id="conn-state">${isConfigured(s) ? '<span class="pill ok">Eingerichtet</span>' : '<span class="pill local">Aus</span>'}</span></h2>
      ${isConfigured(s) ? (syncEntsperrt
        ? '<button type="button" class="btn soft block" id="sync-lock" style="margin-bottom:12px">Fertig, wieder sperren</button>'
        : `<button type="button" class="btn ghost block" id="sync-unlock" style="margin-bottom:12px">${ICON.lock} Gesperrt, zum Ändern entsperren</button>`) : ''}
      <fieldset class="sync-fields" id="sync-fields" ${isConfigured(s) && !syncEntsperrt ? 'disabled' : ''}>
      <div class="row">
        <label class="field"><span>Besitzer</span><input type="text" data-set="owner" value="${esc(s.owner)}" autocapitalize="off" spellcheck="false"></label>
        <label class="field"><span>Repo</span><input type="text" data-set="repo" value="${esc(s.repo)}" autocapitalize="off" spellcheck="false"></label>
      </div>
      <div class="row">
        <label class="field"><span>Branch</span><input type="text" data-set="branch" value="${esc(s.branch)}" autocapitalize="off" spellcheck="false"></label>
        <label class="field"><span>Ordner</span><input type="text" data-set="folder" value="${esc(s.folder)}" autocapitalize="off" spellcheck="false"></label>
      </div>
      <label class="field"><span>Zugangs-Token</span><input type="password" data-set="token" value="${esc(s.token)}" placeholder="github_pat_…" autocapitalize="off" spellcheck="false"></label>
      </fieldset>
      ${isAdmin() && syncEntsperrt && s.token ? `<div class="row" style="margin-bottom:12px"><button type="button" class="btn ghost" id="token-show">Token anzeigen</button><button type="button" class="btn ghost" id="token-copy">Token kopieren</button></div>
        <p class="hint" style="margin-top:-6px">Zum Einrichten eines weiteren eigenen Geräts. Den Token nur an dich selbst schicken.</p>` : ''}
      <div class="toggle" style="margin:4px 0 14px">
        <span><b>Automatisch hochladen</b><small>Sobald Netz da ist, nach jeder Änderung</small></span>
        <label class="switch"><input type="checkbox" data-set="autoSync" ${s.autoSync ? 'checked' : ''}><i></i></label>
      </div>
      <button class="btn ghost block" id="test-btn">Verbindung testen</button>
    </section>

    <section class="section">
      <h2>Administrator <span class="h-right">${isAdmin() ? '<span class="pill ok">Angemeldet</span>' : ''}</span></h2>
      <p class="hint" style="margin-top:0">${isAdmin()
        ? 'Auf diesem Handy darfst du Baustellen und Personal löschen und die Stunden aller Mitarbeiter sehen.'
        : 'Baustellen und Personal löschen und die Stunden aller Mitarbeiter sehen darf nur der Administrator.'}</p>
      ${isAdmin() && s.adminVia === 'freigabe'
        ? '<p class="hint">Vom Chef als Administrator freigegeben. Zurücknehmen kann nur er.</p>'
        : isAdmin()
        ? '<div class="row"><button class="btn ghost" id="admin-pin">PIN ändern</button><button class="btn ghost" id="admin-out">Abmelden</button></div>'
        : '<button class="btn ghost block" id="admin-in">Als Administrator anmelden</button>'}
      ${isAdmin() ? `<a class="btn primary block" href="#/admin-tabelle" id="admin-tabelle-btn" style="margin-top:12px">${ICON.doc} Berichte als Admin bearbeiten</a>
        <p class="hint">Stunden, Personal und Material aller Berichte in einer Tabelle wie in Excel. Die Mitarbeiter sehen weiter, was sie selbst geschrieben haben.</p>` : ''}
      ${isAdmin() && isConfigured(s) ? `<button class="btn ghost block" id="geraete-btn" style="margin-top:10px">${ICON.people} Wer hat die App eingerichtet?</button>` : ''}
    </section>

    ${ablageMoeglich ? `<section class="section">
      <h2>Ablage-Ordner am PC</h2>
      <p class="hint" style="margin-top:0">„Speichern“ unter einem PDF oder einer Excel-Datei legt die Datei in diesem Ordner ab, ohne jedes Mal zu fragen. Von dort lässt sie sich in andere Programme übernehmen.</p>
      <div id="ablage-name" class="hint">Wird geladen …</div>
      <button class="btn ghost block" id="ablage-btn">${ICON.doc} Ordner wählen</button>
    </section>` : ''}

    <a class="scard" href="#/handbuch" style="margin-bottom:12px">
      <div class="sicon">${ICON.doc}</div>
      <div class="body"><div class="title">Handbuch zur App</div><div class="meta">Was die App kann und wie man sie bedient</div></div>
      ${ICON.chevron}</a>

    <a class="scard" href="#/mindmap" style="margin-bottom:12px">
      <div class="sicon">${ICON.mindmap}</div>
      <div class="body"><div class="title">Mindmap der App</div><div class="meta">Alle Funktionen auf einen Blick</div></div>
      ${ICON.chevron}</a>

    <section class="section">
      <h2>Speicher auf dem Handy</h2>
      <div id="storage">Wird berechnet …</div>
    </section>

    <p class="hint" style="text-align:center">Tagesberichte ${APP_VERSION}</p>`;

  const unlock = $('#sync-unlock');
  if (unlock) unlock.onclick = () => syncEntsperren();
  const lock = $('#sync-lock');
  if (lock) lock.onclick = () => { syncEntsperrt = false; renderSettings(); };
  // Nur Admin bei entsperrten Einstellungen: eigenen Token für ein weiteres Gerät kopieren.
  const tokenShow = $('#token-show');
  if (tokenShow) tokenShow.onclick = () => {
    const inp = $('input[data-set="token"]');
    const zeigen = inp.type === 'password';
    inp.type = zeigen ? 'text' : 'password';
    tokenShow.textContent = zeigen ? 'Token verbergen' : 'Token anzeigen';
  };
  const tokenCopy = $('#token-copy');
  if (tokenCopy) tokenCopy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(settings.token);
      toast('Token kopiert. Am anderen Gerät in den Einstellungen einfügen.', 3500);
    } catch {
      window.prompt('Token markieren und kopieren:', settings.token);
    }
  };
  $('#lang-select').onchange = (e) => {
    settings.lang = e.target.value;
    db.saveSettings(settings);
    location.reload();
  };
  $$('#ansicht-seg button').forEach((b) => {
    b.onclick = () => {
      settings = { ...settings, ansicht: b.dataset.ansicht };
      db.saveSettings(settings);
      $$('#ansicht-seg button').forEach((x) => x.setAttribute('aria-checked', x === b));
      ansichtAnwenden();
    };
  });
  $$('[data-set]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.set;
      settings = { ...settings, [key]: el.type === 'checkbox' ? el.checked : el.value.trim() };
      db.saveSettings(settings);
      $('#conn-state').innerHTML = isConfigured(settings) ? '<span class="pill ok">Eingerichtet</span>' : '<span class="pill local">Aus</span>';
      if (key === 'token' || key === 'autoSync') scheduleAutoSync();
    });
  });

  const adminIn = $('#admin-in');
  if (adminIn) adminIn.onclick = () => adminLogin(renderSettings);
  const adminOut = $('#admin-out');
  if (adminOut) adminOut.onclick = () => { setAdmin(false); toast('Abgemeldet.'); renderSettings(); };
  const adminPin = $('#admin-pin');
  if (adminPin) adminPin.onclick = () => changeAdminPin();
  if (ablageMoeglich) {
    const zeigeAblage = async () => {
      const o = await ablageOrdner();
      const el = $('#ablage-name');
      if (!el) return;
      el.innerHTML = o ? `Aktuell: <b>${esc(o.name)}</b>` : 'Noch kein Ordner gewählt.';
      $('#ablage-btn').lastChild.textContent = o ? ' Anderen Ordner wählen' : ' Ordner wählen';
    };
    zeigeAblage();
    $('#ablage-btn').onclick = async () => {
      try { if (await ablageWaehlen()) { toast('Ablage-Ordner gemerkt.'); zeigeAblage(); } } catch { toast('Ordner konnte nicht gewählt werden.'); }
    };
  }
  const geraeteBtn = $('#geraete-btn');
  if (geraeteBtn) geraeteBtn.onclick = () => openGeraete();

  $('#test-btn').onclick = async () => {
    document.activeElement?.blur();
    const btn = $('#test-btn');
    if (!isConfigured(settings)) {
      toast('Bitte zuerst den Token eintragen.');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Teste …';
    try {
      const info = await testConnection(settings);
      $('#conn-state').innerHTML = '<span class="pill ok">Verbunden</span>';
      toast(`Verbunden mit ${info.name}${info.private ? ' (privat)' : ''}.`);
      meldeGeraet(settings, geraetInfo(), { sofort: true }).catch(() => {});
      scheduleAutoSync(500);
    } catch (err) {
      $('#conn-state').innerHTML = '<span class="pill error">Fehler</span>';
      toast(err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verbindung testen';
    }
  };

  const el = $('#storage');
  const reports = await db.allReports();
  const files = (await Promise.all(reports.map((r) => db.filesFor(r.id)))).flat();
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  let html = `<div class="kv"><span>Berichte</span><b>${reports.length}</b></div>
    <div class="kv"><span>Fotos und Dokumente</span><b>${files.length} · ${formatBytes(bytes)}</b></div>`;
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    if (est.quota) {
      const pct = Math.min(100, (est.usage / est.quota) * 100);
      html += `<div class="meter"><i style="width:${Math.max(pct, 1)}%"></i></div>
        <div class="kv"><span>Belegt von verfügbar</span><b>${formatBytes(est.usage)} / ${formatBytes(est.quota)}</b></div>`;
    }
  }
  if (navigator.storage?.persisted) {
    const persisted = await navigator.storage.persisted();
    html += `<div class="kv"><span>Vor automatischem Löschen geschützt</span><b>${persisted ? 'Ja' : 'Nein'}</b></div>`;
    if (!persisted) html += '<p class="hint">Installiere die App auf dem Home-Bildschirm und richte den Sync ein, damit nichts verloren geht.</p>';
  }
  el.innerHTML = html;
}

// ---------- Geräte der Mitarbeiter ----------

function geraetInfo() {
  let id = '';
  try {
    id = localStorage.getItem('tagesberichte.geraet') || '';
    if (!id) {
      id = (crypto.randomUUID?.() || `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`).replace(/-/g, '');
      localStorage.setItem('tagesberichte.geraet', id);
    }
  } catch { /* ohne Speicher keine Meldung */ }
  const ua = navigator.userAgent;
  return {
    geraetId: id,
    version: APP_VERSION,
    sprache: settings.lang || 'de',
    installiert: window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
    plattform: /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'Computer',
    admin: isAdmin(),
  };
}

// Ähnlichkeit zweier Namen von 0 bis 1: Groß-/Kleinschreibung, Akzente, Leerzeichen
// und die Reihenfolge von Vor- und Nachname spielen keine Rolle.
function namensAehnlichkeit(a, b) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const sortiert = (s) => s.split(' ').sort().join(' ');
  const abstand = (x, y) => {
    let vor = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i++) {
      const akt = [i];
      for (let j = 1; j <= y.length; j++) akt[j] = Math.min(vor[j] + 1, akt[j - 1] + 1, vor[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      vor = akt;
    }
    return vor[y.length];
  };
  const wert = (x, y) => (x || y ? 1 - abstand(x, y) / Math.max(x.length, y.length) : 0);
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  return Math.max(wert(x, y), wert(sortiert(x), sortiert(y)));
}

async function openGeraete() {
  const { sheet } = openSheet(`<h2>Wer hat die App eingerichtet?</h2>
    <p class="hint" style="margin-top:0">Ein Handy erscheint hier, sobald dort der Token eingetragen ist und die App einmal mit dem Repo abgeglichen hat.</p>
    <div id="geraete-liste"><p class="hint">Lade …</p></div>`);
  const box = $('#geraete-liste', sheet);
  const darfVergeben = isAdmin() && settings.adminVia !== 'freigabe';
  const meinGeraet = geraetInfo().geraetId;
  let geraete;
  let cfg;
  try {
    [geraete, cfg] = await Promise.all([ladeGeraete(settings), darfVergeben ? loadAdminConfig(settings) : null]);
  } catch (err) {
    box.innerHTML = `<p class="hint">Konnte nicht geladen werden: ${esc(err.message)}</p>`;
    return;
  }
  geraete.sort((a, b) => String(a.name).localeCompare(String(b.name), 'de'));
  const sprache = (id) => SPRACHEN.find((l) => l.id === id)?.deutsch || id || 'Deutsch';
  // Jedes Gerät der ähnlichsten Person zuordnen (mindestens 90 % gleich).
  const leute = (await db.allPeople()).filter((p) => !p.archived && p.name);
  const paare = [];
  geraete.forEach((g, gi) => leute.forEach((p, pi) => {
    const w = namensAehnlichkeit(g.name, p.name);
    if (w >= 0.9) paare.push({ gi, pi, w });
  }));
  paare.sort((x, y) => y.w - x.w);
  const zugeordnet = new Map();
  const vergeben = new Set();
  for (const { gi, pi } of paare) {
    if (zugeordnet.has(gi) || vergeben.has(pi)) continue;
    zugeordnet.set(gi, leute[pi]);
    vergeben.add(pi);
  }
  geraete.forEach((g, gi) => { g.person = zugeordnet.get(gi); });
  const fehlen = sortCrew(leute.filter((p, pi) => !vergeben.has(pi)));
  let admins = new Set(cfg?.admins || []);
  const schalter = (g) => {
    if (!darfVergeben || !g.geraet) return '';
    if (g.geraet === meinGeraet) return '<small>Dein Handy</small>';
    if (g.admin && !admins.has(g.geraet)) return '<small>Admin per PIN. Abmelden nur auf seinem Handy.</small>';
    return `<div class="toggle geraet-admin"><span><b>Administrator</b><small>Wird beim nächsten Abgleich auf seinem Handy wirksam</small></span>
      <label class="switch"><input type="checkbox" data-admin-geraet="${esc(g.geraet)}" ${admins.has(g.geraet) ? 'checked' : ''}><i></i></label></div>`;
  };
  const zeile = (g) => `<div class="geraet">
      <b>${esc(g.name || 'Ohne Namen')}${g.admin || admins.has(g.geraet) ? ' <span class="pill ok">Admin</span>' : ''}</b>
      ${g.person && g.person.name.trim() !== String(g.name || '').trim() ? `<small>In der Personal-Liste: ${esc(g.person.name)}</small>` : ''}
      <small>${esc(g.plattform || '')} · ${esc(sprache(g.sprache))} · Version ${esc(g.version || '?')}</small>
      <small>${g.installiert ? 'Auf dem Home-Bildschirm installiert' : 'Nur im Browser geöffnet'}</small>
      ${schalter(g)}
    </div>`;
  box.innerHTML = (geraete.length
    ? `<h3 class="geraete-h">Eingerichtet (${geraete.length})</h3>${geraete.map(zeile).join('')}`
    : '<p class="hint">Noch kein Handy hat sich gemeldet.</p>')
    + (fehlen.length
      ? `<h3 class="geraete-h">Noch nicht eingerichtet (${fehlen.length})</h3>${fehlen.map((p) => `<div class="geraet fehlt"><b>${esc(p.name)}</b></div>`).join('')}
         <p class="hint">Verglichen wird mit dem Namen aus der Personal-Liste. Der Name in der App muss zu mindestens 90 % gleich geschrieben sein.</p>`
      : '');
  box.querySelectorAll('[data-admin-geraet]').forEach((el) => {
    el.onchange = async () => {
      const g = geraete.find((d) => d.geraet === el.dataset.adminGeraet);
      const name = g?.name || 'dieses Handy';
      if (!confirm(el.checked ? `${name} zum Administrator machen?` : `${name} die Administrator-Rechte entziehen?`)) {
        el.checked = !el.checked;
        return;
      }
      el.disabled = true;
      try {
        const neu = await setzeAdminFreigabe(settings, el.dataset.adminGeraet, el.checked);
        admins = new Set(neu.admins || []);
        toast(el.checked ? `${name} ist ab dem nächsten Abgleich Administrator.` : `${name} ist ab dem nächsten Abgleich kein Administrator mehr.`, 3500);
      } catch (err) {
        el.checked = !el.checked;
        toast(err.message, 4000);
      } finally {
        el.disabled = false;
      }
    };
  });
}

// Vom Chef vergebene oder entzogene Admin-Rechte auf diesem Handy übernehmen.
async function adminFreigabePruefen() {
  let cfg;
  try {
    cfg = await loadAdminConfig(settings);
  } catch {
    return;
  }
  const frei = Boolean(cfg?.admins?.includes(geraetInfo().geraetId));
  if (frei && !isAdmin()) {
    setAdmin(true, 'freigabe');
    toast('Du bist jetzt Administrator.', 3500);
  } else if (!frei && isAdmin() && settings.adminVia === 'freigabe') {
    setAdmin(false);
    toast('Die Administrator-Rechte wurden zurückgenommen.', 3500);
  } else return;
  if (location.hash === '#/einstellungen') renderSettings();
}

// ---------- Sync ----------

async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // nicht überall verfügbar
  }
}

let autoTimer;
let urlaubVorher = new Set();
function scheduleAutoSync(delay = 4000) {
  clearTimeout(autoTimer);
  if (!settings.autoSync || !isConfigured(settings)) return;
  autoTimer = setTimeout(() => {
    if (navigator.onLine) runSync(false);
  }, delay);
}

async function runSync(manual) {
  if (syncing) return;
  if (!navigator.onLine) {
    if (manual) toast('Kein Netz. Der Bericht wird hochgeladen, sobald du wieder online bist.', 3500);
    return;
  }
  syncing = true;
  $('#sync-btn')?.classList.add('spin');
  await adminFreigabePruefen();
  editorHooks?.refresh();
  let result;
  try {
    urlaubVorher = offeneIds();
    result = await syncAll(settings, null, { alle: isAdmin() || await istKolonnenfuehrer(), admin: isAdmin() });
  } finally {
    syncing = false;
  }
  stundenRemoteCache.clear(); // Stunden von anderen Geräten beim nächsten Anzeigen neu laden
  if (result.urlaub) {
    urlaubGeholt = Date.now();
    urlaubMelden(result.urlaub, urlaubVorher);
    await betriebInStunden();
    urlaubBadge();
    if (location.hash === '#/urlaub' && !document.querySelector('.sheet-backdrop.open')) renderUrlaub();
  }
  meldeGeraet(settings, geraetInfo()).catch(() => {});
  if (manual || result.failed) {
    if (result.failed) toast(`${result.failed} Bericht(e) konnten nicht hochgeladen werden.`, 4000);
    else if (result.ok) toast(result.ok === 1 ? 'Bericht hochgeladen.' : `${result.ok} Berichte hochgeladen.`);
    else if (manual) toast('Alles ist bereits hochgeladen.');
  }
  const g = result.geladen;
  if (g && (g.neu || g.geaendert)) {
    const n = g.neu + g.geaendert;
    toast(n === 1 ? '1 Bericht vom Repo geladen.' : `${n} Berichte vom Repo geladen.`);
  } else if (manual && result.ladeFehler && !result.failed) toast(`Berichte laden: ${result.ladeFehler}`, 4000);
  if (manual && result.stammdatenError) toast(`Baustellen/Personal: ${result.stammdatenError}`, 4000);
  // Ansicht aktualisieren, ohne das Formular neu aufzubauen
  if (/^#\/bericht\//.test(location.hash)) editorHooks?.refresh();
  else if ((location.hash || '#/') === '#/') renderList();
  else if (g?.neu && /^#\/baustelle\//.test(location.hash) && !document.querySelector('.sheet-backdrop')) route();
  else if (result.stammdatenChanged && !document.querySelector('.sheet-backdrop')) {
    if (location.hash === '#/baustellen') renderSites();
    else if (location.hash === '#/personal') renderPeople();
  }
  if (location.hash === '#/zeitplan' && !document.querySelector('.sheet-backdrop')) renderZeitplan();
  if (manual && result.abrechnungError) toast(`Abgleich: ${result.abrechnungError}`, 4000);
  if (manual && result.raumaufmassError) toast(`Raumaufmaße sichern: ${result.raumaufmassError}`, 4000);
  if (result.raumaufmass?.kopien) toast(`${result.raumaufmass.kopien} Raumaufmaß(e) wurden auch auf einem anderen Gerät geändert. Deine Fassung liegt als Kopie daneben.`, 6000);
}

// ---------- Start ----------

// Reiter unten antippen: Seite beginnt oben, sonst bleibt die Scroll-Höhe der vorigen Seite stehen
// und Kopf und Umschalter (z. B. Liste|Zeitplan) liegen außer Sicht (1.75.1).
$$('.tabbar a').forEach((a) => a.addEventListener('click', () => window.scrollTo(0, 0)));

// Untere Leiste als Milchglas mit Mulde (1.77.0): der gewählte Reiter schwebt in einer Kugel, die
// Leiste weicht darunter in einem Bogen aus. Die Form ist ein Pfad, der beim Wechsel hinübergleitet.
const leiste = { x: null, lauf: 0 };
// Oberkante Punkt für Punkt: runde Ecken, dazu die Mulde (halbe Breite m, Tiefe t) um x. Am Rand
// darf die Mulde in die Ecke laufen, damit die Kugel auch über dem ersten und letzten Reiter mittig sitzt.
function leistePfad(b, h, x) {
  const r = 24, m = 54, t = 32;
  const ecke = (d) => (d < r ? r - Math.sqrt(r * r - (r - d) ** 2) : 0);
  const mulde = (px) => {
    const u = Math.abs(px - x) / m;
    return u < 1 ? t * ((1 + Math.cos(Math.PI * u)) / 2) ** 0.7 : 0;
  };
  const oben = [];
  for (let px = 0; px <= b; px += 2) {
    oben.push(`${px},${Math.max(ecke(px), ecke(b - px), mulde(px)).toFixed(1)}`);
  }
  if ((b & 1) === 1) oben.push(`${b},${Math.max(r, mulde(b)).toFixed(1)}`);
  return `M${oben.join(' L')} V${h - r} A${r},${r} 0 0 1 ${b - r},${h} H${r} A${r},${r} 0 0 1 0,${h - r} Z`;
}
function leisteZeichnen(x) {
  const bar = $('#tabbar');
  const b = bar.offsetWidth, h = bar.offsetHeight;
  if (!b) return;
  const d = leistePfad(b, h, x);
  $('.tb-glas', bar).style.clipPath = `path('${d}')`;
  $('.tb-linie', bar).setAttribute('viewBox', `0 0 ${b} ${h}`);
  $('.tb-linie path', bar).setAttribute('d', d);
  $('.tb-kugel', bar).style.transform = `translateX(${x - 25}px)`;
}
function leisteFormen() {
  const bar = $('#tabbar');
  if (!bar) return;
  if (!$('.tb-glas', bar)) {
    bar.insertAdjacentHTML('afterbegin', '<div class="tb-glas" aria-hidden="true"></div>'
      + '<svg class="tb-linie" aria-hidden="true"><path/></svg><div class="tb-kugel" aria-hidden="true"></div>');
    addEventListener('resize', () => { leiste.x = null; leisteFormen(); });
  }
  const a = $('.tabbar a.active');
  bar.classList.toggle('ohne-wahl', !a);
  if (!a) return;
  const ziel = a.offsetLeft + a.offsetWidth / 2;
  // Leiste noch unsichtbar (z. B. beim Bearbeiten): später neu messen
  if (!bar.offsetWidth) { leiste.x = null; return; }
  if (leiste.x === null || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    leiste.x = ziel;
    leisteZeichnen(ziel);
    return;
  }
  const von = leiste.x, start = performance.now(), lauf = ++leiste.lauf;
  const schritt = (jetzt) => {
    if (lauf !== leiste.lauf) return;
    const t = Math.min(1, (jetzt - start) / 320);
    leiste.x = von + (ziel - von) * (1 - (1 - t) ** 3);
    leisteZeichnen(leiste.x);
    if (t < 1) requestAnimationFrame(schritt);
  };
  requestAnimationFrame(schritt);
}

window.addEventListener('hashchange', async () => {
  const ed = editorHooks;
  if (ed && ed.hash !== location.hash && ed.hasUnsaved()) {
    if (!confirm('Änderungen am Bericht verwerfen?')) {
      history.replaceState(null, '', ed.hash);
      return;
    }
    await ed.discard();
  } else if (ed) {
    await ed.discard();
  }
  editorHooks = null;
  route();
});
window.addEventListener('online', () => scheduleAutoSync(1000));
window.addEventListener('stammdaten-changed', () => scheduleAutoSync(1500));
// Beim Öffnen der App die Baustellen und das Personal der anderen holen.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') scheduleAutoSync(800);
});
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if ((location.hash || '#/') === '#/') renderList();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('#lightbox').hidden = true; closeMenu(); }
});

// Neue Version: lädt im Hintergrund und wird von selbst aktiv, sobald gerade nichts bearbeitet wird.
let neueVersion = false;
function updateEinspielen() {
  if (!neueVersion) return;
  const ruhig = !/^#\/(bericht|neu)/.test(location.hash) && !document.querySelector('.sheet-backdrop, .pdf-view');
  if (ruhig) location.reload();
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hatteVersion = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hatteVersion || neueVersion) return;
    neueVersion = true;
    updateEinspielen();
  });
  // Raumaufmaß (raumaufmass/) hat einen eigenen Offline-Speicher: gleich mit einrichten, damit es auch ohne Netz öffnet
  navigator.serviceWorker.register('raumaufmass/sw.js').catch(() => {});
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Beim Zurückkehren in die App nach einer neuen Version schauen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}

// Sprache einmal abfragen (beim ersten Start; der Administrator arbeitet auf Deutsch)
function spracheWaehlen() {
  const { sheet, close } = openSheet(`
    <h2>Sprache · Język · Limbă · Јазик · Gjuha</h2>
    <div class="pick-list">${SPRACHEN.map((l) => `<button type="button" class="pick lang-pick" data-lang="${l.id}" data-roh>
      <span class="flag">${l.flagge}</span><span><b>${l.name}</b></span></button>`).join('')}</div>`);
  $$('.lang-pick', sheet).forEach((b) => {
    b.onclick = () => {
      settings.lang = b.dataset.lang;
      db.saveSettings(settings);
      close();
      if (settings.lang !== 'de') location.reload();
    };
  });
}

migrateSites().catch(() => {}).finally(() => {
  route();
  urlaubBadge();
  if (!settings.lang && !settings.admin) spracheWaehlen();
});
scheduleAutoSync(1500);

