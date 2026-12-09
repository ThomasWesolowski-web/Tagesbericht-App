// Selbstprüfung beim Abgleich (1.83.1): Berichte, die auf dem Handy als hochgeladen gelten, aber im Repo
// fehlen, werden noch einmal hochgeladen. Im Browser mit einem nachgebauten GitHub (nur im Speicher).
// Vorher im Hauptordner: python3 -m http.server 8000
// Aufruf: node tests/bericht-fehlt.e2e.mjs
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

const browser = await chromium.launch();
async function geraet({ name, admin = false }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://api.github.com/**', githubRoute);
  await ctx.route('https://api.mymemory.translated.net/**', (r) => r.abort());
  await ctx.route('https://api.brightsky.dev/**', (r) => r.abort());
  const p = await ctx.newPage();
  const fehler = [];
  p.on('pageerror', (e) => fehler.push(e.message));
  await p.goto(URL0);
  await p.evaluate(({ name, admin }) => localStorage.setItem('tagesberichte.settings', JSON.stringify({ token: 'test', author: name, admin, lang: 'de', autoSync: false })), { name, admin });
  await p.reload();
  await p.waitForSelector('.tabbar');
  return { ctx, p, fehler };
}
const abgleichen = (p, alle = false) => p.evaluate(async (alle) => {
  const sync = await import('./sync.js');
  const db = await import('./db.js');
  const r = await sync.syncAll(db.loadSettings(), null, { alle });
  return { ok: r.ok, failed: r.failed, fehlend: r.geladen?.fehlend, ladeFehler: r.ladeFehler };
}, alle);
const bericht = (p, felder) => p.evaluate(async (felder) => {
  const db = await import('./db.js');
  const { newReport } = await import('./report.js');
  const r = { ...newReport(), art: 'tagesbericht', baustelle: 'Musterbaustelle', taetigkeiten: 'Wand verputzt', ...felder };
  await db.putReport(r);
  return r.id;
}, felder);
const zustand = (p, id) => p.evaluate(async (id) => {
  const r = await (await import('./db.js')).getReport(id);
  return r && { dirty: r.dirty, remoteDir: r.remoteDir };
}, id);

const A = await geraet({ name: 'Max Mustermann' });

// 1. Normal gespeicherter Bericht wird hochgeladen
const normal = await bericht(A.p, { datum: '2026-12-01' });
let erg = await abgleichen(A.p);
assert.equal(erg.ok, 1);
assert.ok(repo.has('berichte/2026-12-01_musterbaustelle/bericht.json'));

// 2. Bericht gilt als hochgeladen (mit Ordner), liegt aber nicht im Repo
const ohneUpload = await bericht(A.p, {
  datum: '2026-12-07', dirty: false, syncedAt: Date.now(), remoteDir: '2026-12-07_musterbaustelle',
  remoteFiles: ['berichte/2026-12-07_musterbaustelle/bericht.md', 'berichte/2026-12-07_musterbaustelle/bericht.json'],
});
// 3. Bericht gilt als hochgeladen, hat aber nie einen Ordner bekommen
const ohneOrdner = await bericht(A.p, { datum: '2026-12-08', dirty: false, syncedAt: Date.now() });
// 4. Bericht stand im Repo und wurde dort absichtlich gelöscht: bleibt weg
const geloescht = await bericht(A.p, {
  datum: '2026-11-30', dirty: false, syncedAt: Date.now(), remoteDir: '2026-11-30_musterbaustelle',
  remoteFiles: ['berichte/2026-11-30_musterbaustelle/bericht.json'],
});
frueher.add('berichte/2026-11-30_musterbaustelle/bericht.json');

erg = await abgleichen(A.p);
assert.equal(erg.fehlend, 2, 'zwei fehlende Berichte erkannt');
assert.equal(erg.ok, 2, 'und gleich nachgeschickt');
assert.ok(repo.has('berichte/2026-12-07_musterbaustelle/bericht.json'));
assert.ok(repo.has('berichte/2026-12-08_musterbaustelle/bericht.json'));
assert.ok(!repo.has('berichte/2026-11-30_musterbaustelle/bericht.json'), 'gelöschter bleibt gelöscht');
for (const id of [normal, ohneUpload, ohneOrdner]) assert.equal((await zustand(A.p, id)).dirty, false);
assert.equal((await zustand(A.p, geloescht)).dirty, false);
assert.equal(JSON.parse(repo.get('berichte/2026-12-07_musterbaustelle/bericht.json').buf.toString()).id, ohneUpload);

erg = await abgleichen(A.p);
assert.equal(erg.fehlend, 0, 'beim zweiten Abgleich nichts mehr nachzuholen');
assert.equal(erg.ok, 0);
console.log('Fehlende Berichte werden nachgeschickt: ok');

// 5. Der Administrator bekommt alle drei, fremde Berichte schickt er nicht noch einmal
const D = await geraet({ name: 'Chef', admin: true });
erg = await abgleichen(D.p, true);
assert.equal(erg.ladeFehler, null);
for (const id of [normal, ohneUpload, ohneOrdner]) assert.ok(await zustand(D.p, id), 'beim Admin angekommen');
erg = await abgleichen(D.p, true);
assert.equal(erg.fehlend, 0);
console.log('Admin sieht die nachgeschickten Berichte: ok');

// 6. Menü „Erneut hochladen“ im Bericht
repo.delete('berichte/2026-12-01_musterbaustelle/bericht.json');
frueher.delete('berichte/2026-12-01_musterbaustelle/bericht.json');
await A.p.evaluate((id) => { location.hash = `#/bericht/${id}`; }, normal);
await A.p.waitForSelector('#menu-btn');
await A.p.click('#menu-btn');
await A.p.click('text=Erneut hochladen');
for (let i = 0; i < 100 && !repo.has('berichte/2026-12-01_musterbaustelle/bericht.json'); i++) await A.p.waitForTimeout(100);
assert.ok(repo.has('berichte/2026-12-01_musterbaustelle/bericht.json'));
await A.p.waitForFunction(() => /Hochgeladen/.test(document.querySelector('#sync-state')?.textContent || ''));
console.log('Erneut hochladen: ok');

for (const g of [A, D]) assert.deepEqual(g.fehler, []);
await browser.close();
console.log('Alle Prüfungen bestanden.');
