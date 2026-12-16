// Admin-Korrekturen: Original bleibt, nur Abweichungen werden gespeichert (korrektur.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const speicher = new Map();
globalThis.localStorage = { getItem: (k) => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, String(v)) };
const K = await import('../korrektur.js');

const original = {
  id: 'b1', art: 'tagesbericht', material: 'Putz 8 Sack', taetigkeiten: 'Innenputz',
  mitarbeiter: [
    { personId: 'p1', name: 'Max Mustermann', beginn: '07:00', ende: '16:00', pause: 30 },
    { personId: 'p2', name: 'Erika Beispiel', beginn: '07:00', ende: '16:00', pause: 30 },
  ],
  rapportPosten: [], rapportAngefallen: false,
};

test('ohne Korrektur bleibt der Bericht gleich', () => {
  assert.equal(K.mitKorrektur(original), original);
});

test('nur geänderte Felder werden gespeichert, Original bleibt', () => {
  const fassung = JSON.parse(JSON.stringify(original));
  fassung.mitarbeiter[1].ende = '15:30';
  assert.equal(K.berichtKorrekturSetzen(original, fassung, 'Admin'), true);
  const k = K.berichtKorrektur('b1');
  assert.deepEqual(Object.keys(k.felder), ['mitarbeiter']);
  assert.equal(original.mitarbeiter[1].ende, '16:00');
  const m = K.mitKorrektur(original);
  assert.equal(m.mitarbeiter[1].ende, '15:30');
  assert.equal(m.material, 'Putz 8 Sack');
  const z = K.zeilenVergleich(original, fassung);
  assert.equal(z[1].status, 'geaendert');
  assert.ok(z[1].felder.has('ende') && z[1].felder.has('stunden'));
  assert.equal(z[0].status, 'gleich');
});

test('zurück auf das Original nimmt die Korrektur zurück', () => {
  assert.equal(K.berichtKorrekturSetzen(original, JSON.parse(JSON.stringify(original))), true);
  assert.equal(K.berichtKorrektur('b1'), null);
  assert.equal(K.mitKorrektur(original), original);
});

test('herausgenommene und neue Personen', () => {
  const fassung = JSON.parse(JSON.stringify(original));
  fassung.mitarbeiter = [fassung.mitarbeiter[0], { personId: 'p3', name: 'Lukas Lehrling', beginn: '07:00', ende: '12:00', pause: 0 }];
  const z = K.zeilenVergleich(original, fassung);
  assert.deepEqual(z.map((x) => x.status), ['gleich', 'neu', 'entfernt']);
});

test('Lohn-Korrektur ändert nur die Zeile im Monats-PDF', () => {
  const e = { id: 'tb:b1:p1', typ: 'arbeit', beginn: '07:00', ende: '16:00', pause: 30 };
  assert.equal(K.lohnKorrekturSetzen([{ original: e, neu: { ...e, ende: '15:00' } }]), true);
  assert.equal(K.mitLohnKorrektur(e).ende, '15:00');
  assert.equal(e.ende, '16:00');
  assert.equal(K.lohnKorrekturSetzen([{ original: e, neu: { ...e } }]), true);
  assert.equal(K.mitLohnKorrektur(e), e);
});

test('Mischen: neuere Änderung gewinnt', () => {
  const a = { b1: { felder: { material: 'A' }, updatedAt: 1 } };
  const b = { b1: { felder: { material: 'B' }, updatedAt: 2 }, b2: { weg: true, updatedAt: 5 } };
  const m = K.korrekturMischen(a, b);
  assert.equal(m.b1.felder.material, 'B');
  assert.equal(m.b2.weg, true);
});
