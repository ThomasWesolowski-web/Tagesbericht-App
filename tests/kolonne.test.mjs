// Zusammengefügter Tagesbericht der Kolonne (kolonne.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zusammenfuegen, erwartetePersonen, tagStatus, gleicherName } from '../kolonne.js';

const bericht = (id, autor, baustelle, start, felder = {}) => ({
  id, art: 'tagesbericht', datum: '2026-12-08', createdAt: start, erstelltVon: autor, baustelleId: baustelle, baustelle,
  mitarbeiter: [{ personId: null, name: autor, beginn: '07:00', ende: '11:30', pause: 15 }],
  gewerke: [], taetigkeiten: '', material: '', bemerkungen: '', wetter: [], temperatur: '', ...felder,
});

test('Berichte je Baustelle zusammenfügen, Texte mit Namen davor', () => {
  const liste = [
    bericht('a', 'Max Mustermann', 'Musterstraße', 1, { taetigkeiten: 'Flur verputzt', material: 'Putz 8 Sack', gewerke: ['Putz'], wetter: ['bewoelkt'], temperatur: '4' }),
    bericht('b', 'Erika Musterfrau', 'Musterstraße', 2, { taetigkeiten: 'Wohnzimmer verputzt', gewerke: ['Putz', 'Malerarbeiten'] }),
    bericht('c', 'Max Mustermann', 'Rathaus', 3, { rapportAngefallen: true, rapportPosten: [{ name: 'Max Mustermann', stunden: '1,5', arbeit: 'Risse' }] }),
  ];
  const z = zusammenfuegen(liste);
  assert.equal(z.length, 2);
  const [m, r] = z;
  assert.equal(m.baustelle, 'Musterstraße');
  assert.equal(m.mitarbeiter.length, 2);
  assert.equal(m.taetigkeiten, 'Max Mustermann: Flur verputzt\nErika Musterfrau: Wohnzimmer verputzt');
  assert.equal(m.material, 'Max Mustermann: Putz 8 Sack');
  assert.deepEqual(m.gewerke, ['Putz', 'Malerarbeiten']);
  assert.deepEqual(m.wetter, ['bewoelkt']);
  assert.deepEqual(m.berichtIds, ['a', 'b']);
  assert.equal(m.erstelltVon, 'Max Mustermann, Erika Musterfrau');
  assert.equal(r.rapportAngefallen, true);
  assert.equal(r.rapportPosten.length, 1);
});

test('Ein einziger Verfasser: Texte ohne Namen', () => {
  const [z] = zusammenfuegen([bericht('a', 'Max Mustermann', 'X', 1, { taetigkeiten: 'Gerüst' })]);
  assert.equal(z.taetigkeiten, 'Gerüst');
});

test('Erwartet: ohne Büro, Admin, Ausgeschiedene, Abwesende und Berufsschultag', () => {
  const personal = [
    { name: 'Max Mustermann', kategorie: 'Facharbeiter' },
    { name: 'Erika Musterfrau', kategorie: 'Meister' },
    { name: 'Bea Büro', kategorie: 'Büro' },
    { name: 'Chef Beispiel', kategorie: 'Meister' },
    { name: 'Alt Weg', kategorie: 'Helfer', archived: 1 },
    { name: 'Lea Lehrling', kategorie: 'Lehrling', schultag: 1 }, // Dienstag
    { name: 'Uwe Urlaub', kategorie: 'Helfer' },
  ];
  const e = erwartetePersonen(personal, '2026-12-08', { admins: ['Beispiel Chef'], abwesend: (p) => p.name === 'Uwe Urlaub' });
  assert.deepEqual(e.map((p) => p.name), ['Max Mustermann', 'Erika Musterfrau']);
  // am Mittwoch muss die Lehrling schreiben
  assert.ok(erwartetePersonen(personal, '2026-12-09').some((p) => p.name === 'Lea Lehrling'));
});

test('Status: wer fehlt noch', () => {
  const erwartet = [{ name: 'Max Mustermann' }, { name: 'Erika Musterfrau' }, { name: 'Paul Beispiel' }];
  const liste = [bericht('a', 'Mustermann Max', 'X', 1), bericht('b', 'Erika Musterfrau', 'X', 2)];
  const s = tagStatus(liste, erwartet);
  assert.equal(s.vollstaendig, false);
  assert.deepEqual(s.fehlen.map((p) => p.name), ['Paul Beispiel']);
  // älterer Bericht, in dem einer für mehrere eingetragen hat
  liste[1].mitarbeiter.push({ name: 'Paul Beispiel' });
  assert.equal(tagStatus(liste, erwartet).vollstaendig, true);
  assert.ok(gleicherName('Perneș Florin', 'Florin Pernes'));
});

test('Person nur einmal: eigener Bericht gilt vor älterem Bericht mit mehreren Personen', () => {
  const alt = bericht('alt', 'Max Mustermann', 'Musterstraße', 1, {
    mitarbeiter: [
      { name: 'Erika Musterfrau', beginn: '07:00', ende: '16:00', pause: '' },
      { name: 'Hans Beispiel', beginn: '07:00', ende: '16:00', pause: '' },
    ],
    rapportAngefallen: true, rapportPosten: [{ name: 'Erika Musterfrau', stunden: '3', arbeit: 'Holz' }],
  });
  const eigen = bericht('eigen', 'Erika Musterfrau', 'Musterstraße', 2, { mitarbeiter: [{ name: 'Erika Musterfrau', beginn: '07:00', ende: '16:00', pause: 30 }] });
  const anderswo = bericht('h', 'Hans Beispiel', 'Rathaus', 3, { mitarbeiter: [{ name: 'Hans Beispiel', beginn: '07:00', ende: '16:00', pause: 30 }] });
  const z = zusammenfuegen([alt, eigen, anderswo]);
  const m = z.find((x) => x.baustelle === 'Musterstraße');
  assert.deepEqual(m.mitarbeiter.map((e) => [e.name, e.pause]), [['Erika Musterfrau', 30]]);
  assert.equal(m.rapportPosten.length, 1);
  assert.deepEqual(m.berichtIds, ['alt', 'eigen']);
  const r = z.find((x) => x.baustelle === 'Rathaus');
  assert.equal(r.mitarbeiter.length, 1);
});

test('Person ohne eigenen Bericht in zwei Berichten derselben Baustelle: zuletzt geänderter zählt', () => {
  const a = bericht('a', 'Max Mustermann', 'Musterstraße', 1, { updatedAt: 10, mitarbeiter: [{ name: 'Hans Beispiel', beginn: '07:00', ende: '12:00' }] });
  const b = bericht('b', 'Erika Musterfrau', 'Musterstraße', 2, { updatedAt: 20, mitarbeiter: [{ name: 'Erika Musterfrau', beginn: '07:00', ende: '16:00' }, { name: 'Hans Beispiel', beginn: '07:00', ende: '16:00' }] });
  const [m] = zusammenfuegen([a, b]);
  assert.deepEqual(m.mitarbeiter.map((e) => `${e.name} ${e.ende}`), ['Erika Musterfrau 16:00', 'Hans Beispiel 16:00']);
});
