// Admin-Bearbeitung als Tabelle (1.89.0): Korrekturen des Administrators liegen getrennt vom Bericht
// (korrekturen/korrekturen.json), der Bericht des Mitarbeiters bleibt unverändert; Lohn-Korrektur vor dem
// Monats-PDF. Im Browser mit einem nachgebauten GitHub. Vorher: python3 -m http.server 8000
// Aufruf: node tests/admin-tabelle.e2e.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const { chromium } = pw;
const URL0 = process.env.APP_URL || 'http://localhost:8000/';

// ---------- nachgebautes Repo ----------
const repo = new Map(); // pfad -> { buf, sha }
const frueher = new Set(); // Pfade, die schon einmal im Repo standen (Commit-Verlauf)
let shaZaehler = 0;

async function githubRoute(route) {
  const req = route.request();
  const url = new URL(req.url());
  const m = /^\/repos\/[^/]+\/[^/]+(.*)$/.exec(url.pathname);
  const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (!m) return json(404, {});
  const rest = m[1];
  if (rest === '' || rest.startsWith('/branches/')) return json(200, { permissions: { push: true } });
  if (rest.startsWith('/git/trees/')) {
    return json(200, { truncated: false, tree: [...repo.entries()].map(([path, f]) => ({ path, sha: f.sha, type: 'blob' })) });
  }
  const bl = /^\/git\/blobs\/(.+)$/.exec(rest);
  if (bl) {
    const f = [...repo.values()].find((x) => x.sha === bl[1]);
    return f ? json(200, { content: f.buf.toString('base64') }) : json(404, {});
  }
  if (rest === '/commits') {
    const p = url.searchParams.get('path');
    return json(200, frueher.has(p) || repo.has(p) ? [{ sha: 'c1' }] : []);
  }
  const c = /^\/contents\/(.*)$/.exec(rest);
  if (!c) return json(404, { message: 'nicht nachgebaut' });
  const pfad = c[1].split('/').map(decodeURIComponent).join('/');
  if (req.method() === 'GET') {
    const f = repo.get(pfad);
    if (f) return json(200, { path: pfad, sha: f.sha, content: f.buf.toString('base64'), type: 'file' });
    const kinder = [...repo.entries()].filter(([p]) => p.startsWith(`${pfad}/`));
    if (kinder.length) return json(200, kinder.filter(([p]) => !p.slice(pfad.length + 1).includes('/')).map(([p, x]) => ({ path: p, name: p.split('/').pop(), sha: x.sha, type: 'file' })));
    return json(404, { message: 'Not Found' });
  }
  if (req.method() === 'PUT') {
    const body = JSON.parse(req.postData());
    const alt = repo.get(pfad);
    if (alt && body.sha !== alt.sha) return json(409, { message: 'sha passt nicht' });
    if (!alt && body.sha) return json(422, { message: 'gibt es nicht' });
    const sha = `sha${++shaZaehler}`;
    repo.set(pfad, { buf: Buffer.from(body.content, 'base64'), sha });
    frueher.add(pfad);
    return json(200, { content: { sha, path: pfad } });
  }
  if (req.method() === 'DELETE') {
    repo.delete(pfad);
    return json(200, {});
  }
  return json(405, {});
}

const browser = await chromium.launch({ args: ['--lang=de-DE'], env: { ...process.env, LANG: 'de_DE.UTF-8', LANGUAGE: 'de' } });
const BILDER = process.env.BILDER || '';
async function geraet({ name, admin = false, breite = 390, hoehe = 844 }) {
  const ctx = await browser.newContext({ viewport: { width: breite, height: hoehe }, locale: 'de-DE', deviceScaleFactor: BILDER ? 2 : 1 });
  await ctx.route('https://api.github.com/**', githubRoute);
  await ctx.route('https://api.mymemory.translated.net/**', (r) => r.abort());
  await ctx.route('https://api.brightsky.dev/**', (r) => r.abort());
  const p = await ctx.newPage();
  const fehler = [];
  p.on('pageerror', (e) => fehler.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(URL0);
  await p.evaluate(({ name, admin }) => localStorage.setItem('tagesberichte.settings', JSON.stringify({ token: 'test', author: name, admin, lang: 'de', autoSync: false, wetterAuto: false })), { name, admin });
  await p.reload();
  await p.waitForSelector('.tabbar');
  return { ctx, p, fehler };
}
const abgleichen = (p, alle = false, admin = false) => p.evaluate(async ({ alle, admin }) => {
  const sync = await import('./sync.js');
  const db = await import('./db.js');
  const r = await sync.syncAll(db.loadSettings(), null, { alle, admin });
  return { ok: r.ok, failed: r.failed, fehler: r.abrechnungError, ladeFehler: r.ladeFehler };
}, { alle, admin });
const bild = async (p, name) => { if (BILDER) await p.screenshot({ path: `${BILDER}/${name}.png` }); };
const inhalt = (pfad) => JSON.parse(repo.get(pfad).buf.toString());
const feld = (p, sel, wert) => p.evaluate(({ sel, wert }) => {
  const el = document.querySelector(sel);
  el.value = wert;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, { sel, wert });

// 1. Mitarbeiterin schreibt ihren Tagesbericht und lädt ihn hoch
const M = await geraet({ name: 'Erika Beispiel' });
const rid = await M.p.evaluate(async () => {
  const db = await import('./db.js');
  const { newReport } = await import('./report.js');
  const r = {
    ...newReport(), art: 'tagesbericht', datum: '2026-12-07', baustelle: 'Musterstraße 12', erstelltVon: 'Erika Beispiel',
    taetigkeiten: 'Innenputz EG', material: 'Kalk-Zementputz 8 Sack', rapportAngefallen: false,
    mitarbeiter: [
      { personId: 'p1', name: 'Erika Beispiel', kategorie: 'Facharbeiter', beginn: '07:00', ende: '16:00', pause: 30 },
      { personId: 'p2', name: 'Lukas Lehrling', kategorie: 'Lehrling', beginn: '07:00', ende: '16:00', pause: 30 },
    ],
  };
  await db.putReport(r);
  return r.id;
});
let erg = await abgleichen(M.p);
assert.equal(erg.ok, 1);
const jsonPfad = [...repo.keys()].find((p) => p.endsWith('/bericht.json'));
const vorher = repo.get(jsonPfad).sha;

// 2. Administrator holt den Bericht und korrigiert ihn in der Tabelle
const A = await geraet({ name: 'Chef', admin: true });
await A.p.evaluate(async () => {
  const db = await import('./db.js');
  await db.putPerson({ id: 'p3', name: 'Jonas Probe', kategorie: 'Facharbeiter', archived: 0, createdAt: 1 });
});
erg = await abgleichen(A.p, true, true);
assert.equal(erg.ladeFehler, null);
await A.p.goto(`${URL0}#/einstellungen`);
await A.p.waitForSelector('#admin-tabelle-btn');
await A.p.click('#admin-tabelle-btn');
await A.p.waitForSelector('table.at');
await A.p.evaluate(() => { document.querySelector('.at-filter select').value = ''; });
// Ende von Lukas auf 15:30, Rapport 2 Std. für Erika, Jonas dazunehmen
await feld(A.p, 'input[data-f="ende"][data-k="p2"]', '15:30');
await A.p.waitForTimeout(100);
await feld(A.p, 'input[data-f="rapStunden"][data-k="p1"]', '2');
await A.p.waitForTimeout(100);
await feld(A.p, 'input[data-f="rapArbeit"][data-k="p1"]', 'Holz entsorgen');
await A.p.waitForTimeout(100);
await feld(A.p, 'select[data-f="neu"]', 'p3');
await A.p.waitForTimeout(150);
assert.equal(await A.p.locator('td.ed').count() >= 3, true, 'geänderte Zellen sind markiert');
assert.equal(await A.p.locator('td.at-neu').count() > 0, true, 'neue Person ist markiert');
await bild(A.p, '3-tabelle-stunden-handy');
await A.p.click('#at-tabs [data-tab="material"]');
await feld(A.p, 'textarea[data-f="material"]', 'Kalk-Zementputz 9 Sack, Eckschutzschiene 12 St.');
await A.p.waitForTimeout(150);
await bild(A.p, '4-tabelle-material-handy');
await A.p.click('#at-save');
await A.p.waitForTimeout(300);

const lokal = await A.p.evaluate(async (rid) => {
  const db = await import('./db.js');
  const K = await import('./korrektur.js');
  const r = await db.getReport(rid);
  return { r, k: K.berichtKorrektur(rid), m: K.mitKorrektur(r) };
}, rid);
assert.equal(lokal.r.mitarbeiter[1].ende, '16:00', 'Original im Bericht unverändert');
assert.equal(lokal.r.material, 'Kalk-Zementputz 8 Sack');
assert.equal(lokal.m.mitarbeiter.find((e) => e.personId === 'p2').ende, '15:30');
assert.equal(lokal.m.mitarbeiter.length, 3);
assert.equal(lokal.m.rapportAngefallen, true);
assert.equal(lokal.m.rapportPosten[0].stunden, '2');
assert.equal(lokal.m.material, 'Kalk-Zementputz 9 Sack, Eckschutzschiene 12 St.');
assert.deepEqual(Object.keys(lokal.k.felder).sort(), ['material', 'mitarbeiter', 'rapportAngefallen', 'rapportPosten']);

// 3. Abgleich: Korrektur liegt in eigener Datei, bericht.json bleibt wie von der Mitarbeiterin
erg = await abgleichen(A.p, true, true);
assert.equal(erg.fehler, null);
assert.ok(repo.has('korrekturen/korrekturen.json'));
assert.equal(repo.get(jsonPfad).sha, vorher, 'bericht.json nicht angefasst');
assert.equal(inhalt('korrekturen/korrekturen.json').berichte[rid].felder.material, 'Kalk-Zementputz 9 Sack, Eckschutzschiene 12 St.');

// 4. Mitarbeiterin ändert ihren Bericht noch einmal: sie sieht ihre Fassung, die Korrektur bleibt
await M.p.evaluate(async (rid) => {
  const db = await import('./db.js');
  const r = await db.getReport(rid);
  await db.putReport({ ...r, taetigkeiten: 'Innenputz EG und Flur', updatedAt: Date.now(), dirty: true });
}, rid);
erg = await abgleichen(M.p);
assert.equal(erg.ok, 1);
const beiM = await M.p.evaluate(async (rid) => {
  const K = await import('./korrektur.js');
  return { k: K.berichtKorrektur(rid), r: await (await import('./db.js')).getReport(rid) };
}, rid);
assert.equal(beiM.k, null, 'Mitarbeiter-Handy kennt keine Korrektur');
assert.equal(beiM.r.mitarbeiter[1].ende, '16:00');
assert.ok(repo.has('korrekturen/korrekturen.json'), 'Korrektur bleibt im Repo');
assert.equal(JSON.parse(repo.get(jsonPfad).buf.toString()).mitarbeiter[1].ende, '16:00');

// 5. Admin-Ausgaben nehmen die korrigierte Fassung (zusammengefügter Tagesbericht)
erg = await abgleichen(A.p, true, true);
await A.p.goto(`${URL0}#/kolonne/2026-12-07`);
await A.p.waitForTimeout(600);
const tagText = await A.p.textContent('#view');
assert.ok(tagText.includes('Jonas Probe'), 'dazugenommene Person im zusammengefügten Tagesbericht');
assert.ok(tagText.includes('15:30'), 'korrigierte Zeit im zusammengefügten Tagesbericht');

// 5b. Aus dem Tag und aus der Liste „Als Admin bearbeiten“
await A.p.click('#kol-admin');
await A.p.waitForSelector('#at-ganz');
assert.ok(A.p.url().endsWith('#/admin-tabelle'));
assert.ok((await A.p.textContent('#at-sub')).startsWith('1 Bericht'), 'nur der eine Tag');
await bild(A.p, '8-tag-als-admin');
await A.p.click('#back');
await A.p.waitForSelector('#kol-admin');
assert.ok(A.p.url().endsWith('#/kolonne/2026-12-07'), 'Zurück führt zum Tag');
await A.p.goto(`${URL0}#/tagesberichte`);
await A.p.waitForSelector('#kf-admin');
await A.p.click('#kf-admin');
await A.p.waitForSelector('#at-tabelle table');
assert.equal(await A.p.$('#at-ganz'), null, 'ganzer Monat');
await A.p.click('#back');
await A.p.waitForSelector('#kf-admin');

// 6. Bericht öffnen: Hinweis und Knopf „Als Admin bearbeiten (Tabelle)“
await A.p.goto(`${URL0}#/bericht/${rid}`);
await A.p.waitForSelector('.at-banner');
await bild(A.p, '2-bericht-als-admin-bearbeiten');
await A.p.click('.at-banner a');
await A.p.waitForSelector('table.at');
assert.equal(await A.p.locator('tbody[data-bericht]').count(), 1, 'nur dieser Bericht');
assert.equal(await A.p.inputValue('textarea[data-f="taetigkeiten"]').catch(() => null), null, 'Handy: Texte im zweiten Reiter');
await A.p.click('#at-tabs [data-tab="material"]');
assert.equal(await A.p.inputValue('textarea[data-f="taetigkeiten"]'), 'Innenputz EG und Flur', 'neuer Text der Mitarbeiterin kommt an');

// 6b. Excel einlesen: Pause von Erika in der Excel-Datei auf 45 Minuten
const xlsxPfad = '/tmp/admin-tabelle-test.xlsx';
const bytes = await A.p.evaluate(async (rid) => {
  const { xlsxTabelle } = await import('./verbrauch.js');
  const kopf = ['Datum', 'Baustelle', 'Art', 'Person', 'Kategorie', 'Beginn', 'Ende', 'Pause (Min.)', 'Stunden', 'Rapport (Std.)', 'Rapport-Arbeit', 'Kennung'];
  const d = xlsxTabelle([['Stunden und Personal', kopf.map(() => 10), [[{ fett: true }, ...kopf],
    ['07.12.2026', 'Musterstraße 12', 'Tagesbericht', 'Erika Beispiel', 'Facharbeiter', '07:00', '16:00', 45, 8.25, 2, 'Holz entsorgen', `${rid}|p1`]]]]);
  return [...d];
}, rid);
(await import('node:fs')).writeFileSync(xlsxPfad, Buffer.from(bytes));
await A.p.click('#at-tabs [data-tab="stunden"]');
await A.p.setInputFiles('#at-xlsx-in', xlsxPfad);
await A.p.waitForTimeout(500);
assert.equal(await A.p.inputValue('input[data-f="pause"][data-k="p1"]'), '45', 'Pause aus Excel übernommen');
assert.equal(await A.p.inputValue('input[data-f="ende"][data-k="p2"]'), '15:30', 'andere Werte bleiben');
await A.p.click('#at-save');
await A.p.waitForTimeout(300);
assert.equal(await A.p.evaluate(async (rid) => (await import('./korrektur.js')).mitKorrektur(await (await import('./db.js')).getReport(rid)).mitarbeiter.find((e) => e.personId === 'p1').pause, rid), 45);

// 6c. Neuer Tag nur beim Administrator (1.90.0): kein echter Bericht, keine Stunden, Mitarbeiter bekommen ihn nicht
await A.p.goto(`${URL0}#/admin-tabelle`);
await A.p.waitForSelector('#at-neu-tag');
await A.p.click('#at-neu-tag');
await A.p.waitForSelector('#nt-datum');
await A.p.fill('#nt-datum', '2026-12-09');
await A.p.selectOption('#nt-bs', '__frei');
await A.p.fill('#nt-frei', 'Rathaus Neustadt');
await A.p.click('#nt-ok');
await A.p.waitForTimeout(600);
const tagId = await A.p.evaluate(async () => (await import('./korrektur.js')).adminTage()[0]?.id);
assert.ok(tagId, 'Tag angelegt');
await A.p.waitForSelector(`select[data-f="neu"][data-r="${tagId}"]`);
await A.p.waitForTimeout(500);
await A.p.waitForSelector(`select[data-f="neu"][data-r="${tagId}"]`);
await feld(A.p, `select[data-f="neu"][data-r="${tagId}"]`, 'p3');
await A.p.waitForTimeout(150);
await feld(A.p, `input[data-f="ende"][data-r="${tagId}"][data-k="p3"]`, '12:00');
await A.p.waitForTimeout(150);
await bild(A.p, '7-neuer-tag-handy');
await A.p.click('#at-save');
await A.p.waitForTimeout(500);
const tag = await A.p.evaluate(async (id) => {
  const db = await import('./db.js');
  const K = await import('./korrektur.js');
  return { imDb: Boolean(await db.getReport(id)), t: K.adminTage().find((x) => x.id === id), stunden: (await db.allStunden()).filter((e) => e.datum === '2026-12-09').length };
}, tagId);
assert.equal(tag.imDb, false, 'kein echter Bericht');
assert.equal(tag.t.mitarbeiter[0].name, 'Jonas Probe');
assert.equal(tag.t.mitarbeiter[0].ende, '12:00');
assert.equal(tag.stunden, 0, 'keine Stunden daraus');
erg = await abgleichen(A.p, true, true);
assert.equal(erg.fehler, null);
assert.equal(inhalt('korrekturen/korrekturen.json').tage[tagId].bericht.baustelle, 'Rathaus Neustadt');
assert.ok(![...repo.keys()].some((p) => p.includes('2026-12-09')), 'nichts unter berichte/ oder stunden/');
await A.p.goto(`${URL0}#/kolonne/2026-12-09`);
await A.p.waitForTimeout(600);
assert.ok((await A.p.textContent('#view')).includes('Jonas Probe'), 'Tag im zusammengefügten Tagesbericht');
erg = await abgleichen(M.p);
assert.equal(await M.p.evaluate(async () => (await (await import('./db.js')).allReports()).length), 1, 'Mitarbeiterin bekommt den Tag nicht');

// 7. Lohn-Korrektur vor dem Monats-PDF
await A.p.evaluate(async () => {
  const db = await import('./db.js');
  const { newStunde } = await import('./stunden.js');
  await db.putStunde(newStunde({ id: 's1', name: 'Erika Beispiel', personId: 'p1', datum: '2026-12-07', beginn: '07:00', ende: '16:00', pause: 30, baustelle: 'Musterstraße 12' }));
  await db.putStunde(newStunde({ id: 's2', name: 'Erika Beispiel', personId: 'p1', datum: '2026-12-08', beginn: '07:00', ende: '16:00', pause: 30, baustelle: 'Musterstraße 12' }));
});
await A.p.goto(`${URL0}#/stunden`);
await A.p.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('tagesberichte.settings'));
  localStorage.setItem('tagesberichte.settings', JSON.stringify({ ...s, stundenPerson: { id: 'p1', name: 'Erika Beispiel' } }));
});
await A.p.reload();
await A.p.waitForSelector('#stunden-alle-pdf');
await A.p.click('#stunden-alle-pdf');
await A.p.waitForSelector('#lohn-tabelle table.at');
await feld(A.p, '#lohn-tabelle input[data-id="s2"][data-f="ende"]', '14:00');
await A.p.waitForTimeout(150);
assert.ok(await A.p.locator('#lohn-tabelle td.ed').count() >= 2);
await A.p.evaluate(() => { document.querySelector('#lohn-tabelle .at-wrap').scrollLeft = 160; });
await bild(A.p, '6-lohn-korrektur-handy');
await A.p.click('#lohn-pdf');
await A.p.waitForSelector('.pdf-view');
const lohn = await A.p.evaluate(async () => {
  const db = await import('./db.js');
  const K = await import('./korrektur.js');
  const s2 = (await db.allStunden()).find((e) => e.id === 's2');
  return { s2, k: K.lohnKorrektur('s2') };
});
assert.equal(lohn.s2.ende, '16:00', 'Stunden der Mitarbeiterin unverändert');
assert.equal(lohn.k.ende, '14:00');

assert.deepEqual(M.fehler, []);
assert.deepEqual(A.fehler, []);

// Bilder für den PC (breite Ansicht)
if (BILDER) {
  const P = await geraet({ name: 'Chef', admin: true, breite: 1366, hoehe: 860 });
  await abgleichen(P.p, true, true);
  await P.p.goto(`${URL0}#/admin-tabelle`);
  await P.p.waitForSelector('table.at');
  await bild(P.p, '5-tabelle-am-pc');
  await P.p.goto(`${URL0}#/einstellungen`);
  await M.p.goto(`${URL0}#/einstellungen`);
  const E = await geraet({ name: 'Chef', admin: true });
  await E.p.goto(`${URL0}#/einstellungen`);
  await E.p.waitForSelector('#admin-tabelle-btn');
  await E.p.evaluate(() => document.querySelector('#admin-tabelle-btn').scrollIntoView({ block: 'center' }));
  await bild(E.p, '1-einstellungen-admin');
}
await browser.close();
console.log('Admin-Bearbeitung als Tabelle: ok');
