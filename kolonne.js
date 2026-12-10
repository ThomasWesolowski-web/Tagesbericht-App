// Zusammengefügter Tagesbericht der Kolonne (ab 1.87.0)
// Jeder schreibt seinen eigenen Tagesbericht (nur mit sich selbst als Personal). Für den Admin und
// den Kolonnenführer werden die Berichte aller Mitarbeiter eines Tages zu einem Tagesbericht
// zusammengefügt, je Baustelle ein Abschnitt. Gespeichert wird dabei nichts Neues: der
// zusammengefügte Bericht entsteht beim Ansehen aus den einzelnen Berichten.
// Rein rechnend, ohne Oberfläche (mit Node testbar: tests/kolonne.test.mjs).

// Namen vergleichen wie bei Stunden und Urlaub: gleiche Namensteile, ohne Sonderzeichen
export const namensTeile = (n) => (n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
export const gleicherName = (a, b) => Boolean(namensTeile(a)) && namensTeile(a) === namensTeile(b);

const BUERO = 'Büro';
const kategorie = (p) => p?.kategorie || p?.funktion || '';
const baustellenSchluessel = (r) => r.baustelleId || (r.baustelle || '').trim().toLowerCase() || 'ohne';

// Freitext mit Namen davor; schreibt nur einer, bleibt der Text, wie er ist
function texte(berichte, feld, autorVon, mitNamen) {
  return berichte
    .filter((r) => (r[feld] || '').trim())
    .map((r) => (mitNamen ? `${autorVon(r)}: ${r[feld].trim()}` : r[feld].trim()))
    .join('\n');
}

// Berichte eines Tages je Baustelle zusammenfügen. Ergebnis: Berichte in der gewohnten Form
// (art tagesbericht), damit Anzeige, Stundenrechnung und PDF wie bei einem einzelnen Bericht gehen.
// Eine Person soll im zusammengefügten Tag nur einmal zählen. Ältere Berichte (vor 1.87.0) führen
// mehrere Personen; schreibt eine davon am selben Tag ihren eigenen Bericht, gilt nur dieser.
// Steht sie ohne eigenen Bericht in mehreren Berichten derselben Baustelle, zählt der zuletzt geänderte.
function personalOhneDoppelte(liste, berichte, autorVon) {
  const eigene = new Set(berichte.map((r) => namensTeile(autorVon(r))).filter(Boolean));
  const gewaehlt = new Map(); // Name -> Bericht, dessen Eintrag gilt
  for (const r of liste) {
    for (const e of Array.isArray(r.mitarbeiter) ? r.mitarbeiter : []) {
      const k = namensTeile(e.name);
      if (!k) continue;
      if (eigene.has(k) && namensTeile(autorVon(r)) !== k) continue;
      const bisher = gewaehlt.get(k);
      if (!bisher || (r.updatedAt || r.createdAt || 0) > (bisher.updatedAt || bisher.createdAt || 0)) gewaehlt.set(k, r);
    }
  }
  const gilt = (r, name) => gewaehlt.get(namensTeile(name)) === r;
  return {
    mitarbeiter: liste.flatMap((r) => (Array.isArray(r.mitarbeiter) ? r.mitarbeiter : []).filter((e) => !namensTeile(e.name) || gilt(r, e.name))),
    // Rapportstunden bleiben alle stehen: sie stehen oft nur im Bericht dessen, der sie eingetragen hat
    rapportPosten: liste.flatMap((r) => (r.rapportAngefallen ? r.rapportPosten || [] : [])),
  };
}

export function zusammenfuegen(berichte, autorVon = (r) => r.erstelltVon || '') {
  const gruppen = new Map();
  for (const r of [...berichte].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
    const k = baustellenSchluessel(r);
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(r);
  }
  const autorenGesamt = new Set(berichte.map((r) => namensTeile(autorVon(r))));
  return [...gruppen.values()].map((liste) => {
    const [erster] = liste;
    const autoren = [...new Set(liste.map((r) => autorVon(r)).filter(Boolean))];
    const mitNamen = autorenGesamt.size > 1;
    const wetterVon = liste.find((r) => (r.wetter || []).length || r.temperatur) || erster;
    const { mitarbeiter, rapportPosten } = personalOhneDoppelte(liste, berichte, autorVon);
    return {
      ...erster,
      id: `kolonne:${erster.datum}:${baustellenSchluessel(erster)}`,
      art: 'tagesbericht',
      mitarbeiter,
      gewerke: [...new Set(liste.flatMap((r) => r.gewerke || []))],
      gewerkFrei: [...new Set(liste.map((r) => (r.gewerkFrei || '').trim()).filter(Boolean))].join(', '),
      taetigkeiten: texte(liste, 'taetigkeiten', autorVon, mitNamen),
      material: texte(liste, 'material', autorVon, mitNamen),
      bemerkungen: texte(liste, 'bemerkungen', autorVon, mitNamen),
      wetter: [...(wetterVon.wetter || [])],
      temperatur: wetterVon.temperatur || '',
      rapportAngefallen: rapportPosten.length ? true : liste.some((r) => r.rapportAngefallen === false) ? false : null,
      rapportPosten,
      erstelltVon: autoren.join(', '),
      autoren,
      berichtIds: liste.map((r) => r.id),
      zusammengefuegt: true,
    };
  });
}

// Wer wird an dem Tag mit einem Tagesbericht erwartet?
// Alle aus der Personal-Liste außer Büro, Admins und Ausgeschiedenen; nicht erwartet wird, wer an dem
// Tag abwesend ist (Urlaub, Krank, Berufsschule …) oder als Lehrling seinen Berufsschultag hat.
export function erwartetePersonen(personal, datum, { admins = [], abwesend = () => false } = {}) {
  const wt = new Date(`${datum}T12:00:00`).getDay() - 1; // 0 = Montag
  return personal.filter((p) => p?.name
    && !p.archived
    && kategorie(p) !== BUERO
    && !admins.some((a) => gleicherName(a, p.name))
    && !(kategorie(p) === 'Lehrling' && p.schultag !== '' && p.schultag != null && Number(p.schultag) === wt)
    && !abwesend(p));
}

// Wer hat geschrieben, wer fehlt noch? Als „da“ zählt der Verfasser eines Berichts und jede Person,
// die in einem Bericht als Personal steht (ältere Berichte mit mehreren Personen).
export function tagStatus(berichte, erwartete, autorVon = (r) => r.erstelltVon || '') {
  const namen = new Set();
  for (const r of berichte) {
    namen.add(namensTeile(autorVon(r)));
    for (const e of Array.isArray(r.mitarbeiter) ? r.mitarbeiter : []) namen.add(namensTeile(e.name));
  }
  const fehlen = erwartete.filter((p) => !namen.has(namensTeile(p.name)));
  const autoren = [...new Set(berichte.map((r) => autorVon(r)).filter(Boolean))];
  return { autoren, fehlen, vollstaendig: fehlen.length === 0 };
}
