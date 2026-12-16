// Doppelte Ordner (1.90.1): liegt derselbe Bericht im Repo in mehreren Ordnern (…-2, …-3), bekommt jedes
// Admin-Gerät den zuletzt geänderten, egal in welcher Reihenfolge die Ordner kommen. Bis 1.90.0 blieb ein
// zweites Admin-Handy beim zuerst geladenen Ordner, oft dem ältesten.
// Vorher: python3 -m http.server 8000. Aufruf: node tests/doppelte-ordner.e2e.mjs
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

const bericht = (ende, pause, updatedAt, material) => Buffer.from(JSON.stringify({
  id: 'r-doppelt', art: 'tagesbericht', datum: '2026-12-08', baustelle: 'Musterstraße 12', erstelltVon: 'Max Mustermann',
  createdAt: 1, updatedAt, taetigkeiten: 'Putz anspitzen', material,
  mitarbeiter: [{ personId: 'p1', name: 'Max Mustermann', kategorie: 'Facharbeiter', beginn: '07:00', ende, pause }],
}));
const P = 'berichte/2026-12-08_musterstrasse-12';
repo.set(`${P}/bericht.json`, { buf: bericht('16:00', '', 100, ''), sha: 'alt' });
repo.set(`${P}-2/bericht.json`, { buf: bericht('16:00', '', 200, ''), sha: 'mittel' });
repo.set(`${P}-3/bericht.json`, { buf: bericht('16:30', 30, 300, 'Bauschutt'), sha: 'neu' });

const stand = (p) => p.evaluate(async () => {
  const r = (await (await import('./db.js')).allReports()).find((x) => x.id === 'r-doppelt');
  return r && { ende: r.mitarbeiter[0].ende, pause: r.mitarbeiter[0].pause, material: r.material, dir: r.remoteDir };
});

// 1. Neues Admin-Gerät: bekommt den neuesten Ordner
const A = await geraet({ name: 'Chef', admin: true });
let erg = await abgleichen(A.p, true, true);
assert.equal(erg.ladeFehler, null);
assert.deepEqual(await stand(A.p), { ende: '16:30', pause: 30, material: 'Bauschutt', dir: '2026-12-08_musterstrasse-12-3' });

// 2. Gerät mit altem Stand (so wie bis 1.90.0 geladen): holt beim nächsten Abgleich den neuesten
const B = await geraet({ name: 'Zweiter Chef', admin: true });
await B.p.evaluate(async () => {
  const db = await import('./db.js');
  await db.putReport({ id: 'r-doppelt', art: 'tagesbericht', datum: '2026-12-08', baustelle: 'Musterstraße 12', erstelltVon: 'Max Mustermann',
    createdAt: 1, updatedAt: 100, status: 'synced', fremd: true, remoteDir: '2026-12-08_musterstrasse-12', material: '',
    mitarbeiter: [{ personId: 'p1', name: 'Max Mustermann', kategorie: 'Facharbeiter', beginn: '07:00', ende: '16:00', pause: '' }] });
  localStorage.setItem('tagesberichte.geladen', JSON.stringify({ modus: 'alle', pfade: { 'berichte/2026-12-08_musterstrasse-12/bericht.json': 'alt' } }));
});
erg = await abgleichen(B.p, true, true);
assert.equal(erg.ladeFehler, null);
assert.deepEqual(await stand(B.p), { ende: '16:30', pause: 30, material: 'Bauschutt', dir: '2026-12-08_musterstrasse-12-3' });

// 3. Der Verfasser mit offener Änderung behält seine Fassung
const V = await geraet({ name: 'Max Mustermann' });
await V.p.evaluate(async () => {
  const db = await import('./db.js');
  await db.putReport({ id: 'r-doppelt', art: 'tagesbericht', datum: '2026-12-08', baustelle: 'Musterstraße 12', erstelltVon: 'Max Mustermann',
    createdAt: 1, updatedAt: 400, status: 'draft', dirty: true, remoteDir: '2026-12-08_musterstrasse-12-3', material: 'Eigene Änderung',
    mitarbeiter: [{ personId: 'p1', name: 'Max Mustermann', kategorie: 'Facharbeiter', beginn: '07:00', ende: '17:00', pause: 30 }] });
});
await V.p.evaluate(async () => {
  const sync = await import('./sync.js');
  const db = await import('./db.js');
  await sync.pullReports(db.loadSettings());
});
assert.equal((await stand(V.p)).material, 'Eigene Änderung');

for (const g of [A, B, V]) assert.deepEqual(g.fehler, []);
await browser.close();
console.log('Doppelte Ordner: ok');
