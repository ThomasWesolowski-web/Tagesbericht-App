# Tagesbericht-App

Web-App für Tagesberichte, die auf dem Handy läuft und auch ohne Netz funktioniert.
Berichte werden zuerst auf dem Handy gespeichert und danach in das private Repo
[`Rapporte-`](https://github.com/ThomasWesolowski-web/Rapporte-) in den Ordner `berichte/` hochgeladen.
Im Reiter **Stunden** steht seit 1.86.0 der **Tagesbericht** (ein Tag, mehrere Baustellen; je Baustelle Zeiten,
Arbeit, Material, Rapportstunden, Fotos). Seit 1.87.0 schreibt jeder seinen eigenen Tagesbericht, als Personal steht nur das
angemeldete Konto; daraus entstehen beim Speichern seine Stunden. Admin und Kolonnenführer (in der Personal-Liste festgelegt)
sehen unter Stunden › Tagesberichte einen zusammengefügten Tagesbericht pro Tag (`kolonne.js`) mit allen Mitarbeitern und wer
noch fehlt; der Kolonnenführer holt beim Abgleich alle Berichte und kann sie lesen. Urlaub, Krank, Feiertag und Berufsschule
werden weiter eigens eingetragen, Büro-Personen tragen ihre Arbeitszeit direkt ein und zählen nicht zur Kolonne. Der Reiter **Berichte**
enthält nur noch Rapporte und Bedenkenanmeldungen (ältere Tagesberichte unter „Ältere Tagesberichte“).
Pro Mitarbeiter und Monat landen `stunden/<JJJJ-MM>_<name>.md`, `.json` und `.pdf` im Repo.
Wer die App auf mehreren Geräten nutzt (z. B. Handy und PC), sieht und bearbeitet seine Stunden auf allen;
der Administrator kann die Stunden aller Mitarbeiter bearbeiten. Pro Eintrag gilt die neuere Änderung.
Unter **Stunden → Urlaub** gibt es einen Urlaubskalender (Kalenderwochen, Feiertage Baden-Württemberg).
Jeder beantragt dort seinen Urlaub, der Administrator genehmigt oder lehnt ab (genehmigte Arbeitstage
kommen als „Urlaub“ in den Stundennachweis); jeder Antrag liegt als
`urlaub/<JJJJ>_<name>_<id>.json` im Repo.
Der Administrator trägt dort auch Ereignisse für alle ein, z. B. die Weihnachtsfeier
(`urlaub/<JJJJ>_ereignis_<id>.json`, zählen nicht als Urlaub), auch wiederkehrend
(täglich Mo–Fr, wöchentlich, monatlich, jährlich).

Seit 1.89.0 kann der Administrator Berichte unter Einstellungen › Administrator › „Berichte als Admin bearbeiten“
(oder im Bericht über „Als Admin bearbeiten (Tabelle)“) wie in Excel korrigieren: Stunden, Personal, Rapportstunden,
Material und „Was gemacht“. Die Korrektur liegt getrennt vom Bericht in `korrekturen/korrekturen.json` (`korrektur.js`),
der Mitarbeiter sieht weiter seine Fassung; PDFs, Zusammenfassung, Materialliste und der zusammengefügte Tagesbericht
des Administrators nehmen die korrigierte Fassung ohne Markierung. Vor dem Monats-PDF aller Mitarbeiter stehen die
geschriebenen Stunden in einer Tabelle und lassen sich nur für den Lohn nachbearbeiten (ebenfalls in `korrekturen.json`).
Seit 1.90.0 legt der Administrator in der Tabelle mit „Neuer Tag“ fehlende Tage an. Sie stehen nur in
`korrekturen.json` (`tage`), sind keine Berichte unter `berichte/`, erzeugen keine Stunden und kommen bei keinem Mitarbeiter an;
Zusammenfassung und zusammengefügter Tagesbericht des Administrators zählen sie mit.

Baustellen und Personal werden mit `stammdaten/baustellen.json` und `stammdaten/personal.json`
im selben Repo abgeglichen, damit alle Handys dieselben Listen haben (pro Eintrag gewinnt die neuere Änderung).

In diesem Repo liegt nur der App-Code. Es enthält keine Berichte und keine Zugangsdaten.

## Was die App kann

- Bericht mit Datum, Baustelle, Auftragsnummer, Personal, Arbeitszeit (Stunden werden
  ausgerechnet), Wetter, ausgeführten Arbeiten, Material und Bemerkungen
- Wetter automatisch über den Standort des Handys (`wetter.js`): Daten des Deutschen Wetterdienstes
  über [Bright Sky](https://brightsky.dev) (ohne Konto/Schlüssel); der Standort wird auf etwa 1 km
  gerundet, nur für die Abfrage benutzt und nicht gespeichert. Ohne Netz oder Erlaubnis von Hand.
- Fotos mit der Kamera aufnehmen oder Dateien (PDF, Lieferscheine …) anhängen;
  Fotos werden auf etwa 1600 Pixel verkleinert
- Alles wird sofort offline auf dem Handy gespeichert (IndexedDB) und kann jederzeit geändert werden
- Rapportstunden im Tagesbericht: Frage „Sind Rapportstunden angefallen?“, bei Ja Stunden und Arbeit je Person; im Bericht und PDF getrennt von den normalen Stunden (Aufteilung normal/Rapport/Gesamt)
- Materialliste aus den Rapporten einer Baustelle: Mengen im Feld „Material und Geräte“ werden erkannt und je Material summiert, als PDF mit Briefkopf und als Excel-Datei (`verbrauch.js`)
- Bedenkenanmeldung nach § 4 Abs. 3 VOB/B als dritte Art unter „Neuer Bericht“: vorformulierte Anlässe für Putz, Stuck und Trockenbau, PDF als Brief mit Briefkopf, Fotos als Anlage, Empfangsbestätigung (`bedenken.js`, `tests/bedenken.test.mjs`)
- Am PC (Chrome/Edge): Knopf „Speichern“ unter jedem PDF und jeder Excel-Datei legt die Datei in einen einmal gewählten Ablage-Ordner, z. B. zur Übernahme in ein Büroprogramm (`ablage.js`); am Handy bleibt es beim Teilen-Menü
- Pläne und Dokumente an der Baustelle (PDF, Bilder), abgeglichen unter `stammdaten/plaene/`;
  im Bericht einen Plan (bei PDFs eine Seite) markieren: bearbeitete Flächen ausmalen, Stift,
  Pfeil, Text, Zoom mit zwei Fingern, und Fotos als nummerierte Pins an die Stelle setzen, an der
  sie entstanden sind (`plaene.js`, `markup.js`). Im PDF steht der Plan über die ganze Breite,
  die Fotos tragen dieselbe Nummer. Pläne werden mit bis zu 8 Megapixeln geladen, PDFs beim
  Hineinzoomen scharf nachgezeichnet; Hand zum Verschieben, Strichstärke Dünn/Mittel/Dick oder Regler;
  beim Pin direkt ein Foto aufnehmen oder vom Handy wählen (wird an den Bericht gehängt)
- Handbuch in der App unter *Einstellungen › Handbuch zur App* (`handbuch.md`, Kopie des Handbuchs, offline verfügbar)
- Mindmap aller Funktionen unter *Einstellungen › Mindmap der App* (`mindmap.js`, Äste zum Aufklappen)
- Upload als ein Commit pro Bericht, sobald Netz da ist
- Foto-Aufmaß im Reiter Aufmaß: Perspektiv-Rahmen (4 Ecken eines bekannten Rechtecks, Entzerrung per Homografie); Formen werden fertig abgesteckt und über die Eckpunkte angepasst, Zoom per Knöpfen oder zwei Fingern; Teil antippen wählt es aus, blauer Punkt verschiebt, Kopie dupliziert; Ecken-Magnet (Ecken rasten an Ecken im Foto ein) und Öffnung erkennen per Antippen, beides auf dem Handy ohne Internet (`erkennen.js`)
  oder bekannte Länge und Höhe im Foto markieren, daraus den Maßstab
  berechnen, Flächen, Öffnungen und Strecken antippen; Öffnungen nach VOB/C übermessen oder abziehen,
  Laibungen gesondert. Läuft komplett im Browser, Maße sind nur ungefähr (`fotoaufmass.js`)
- Raumaufmaß, vorübergehend als eigene App unter `raumaufmass/`
  (https://thomaswesolowski-web.github.io/Tagesbericht-App/raumaufmass/, Aufmaße und eigene Material-Systeme
  mit Token im Repo `Rapporte-` unter `raumaufmass/` gesichert (`raumaufmass/ra-sync.js`),
  PDF zum Teilen; in der Berichte-App bleiben alte Räume nur sichtbar): Raum frei skizzieren (Finger, Stift, Maus), daraus gerade Wände
  (Douglas-Peucker, Ecken, Ausrichten 0/90/45°, Schließen); Maßstab über ein echtes Maß, weitere Maße
  mit Ausgleich und Widerspruchsprüfung; Wände/Ecken bearbeiten, Türen und Fenster, Raumhöhe;
  Boden, Decke, Wand netto und Umfang, Grundriss maßstäblich im PDF, Export SVG/DXF
  Kniestock und Dachschräge je Wand (Dachflächen als Ebenen: Satteldach, Walmdach, Giebelwände),
  Dachfenster, Decke waagerecht und Schrägflächen als eigene Positionen;
  Körper in der Fläche (Kamin, Säule) als Abzug; gemessene Wände bleiben beim Ziehen fest;
  mehrere Räume in einem Grundriss (Raum Wand an Wand anbauen, Räume verschieben und andocken), Grundriss gesamt
  im PDF; 3-D-Ansicht zum Drehen (`raumaufmass/ansicht3d.js`)
  (`raumaufmass/raumgeometrie.js` rechnet, `raumaufmass/raumaufmass.js` ist der Editor,
  `raumaufmass/ra-app.js` die Liste und das PDF; Tests in `tests/`)

## Einrichten

1. GitHub Pages einschalten: *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
2. Die Adresse `https://thomaswesolowski-web.github.io/Tagesbericht-App/` auf dem Handy öffnen
   und „Zum Home-Bildschirm“ wählen.
3. Auf GitHub einen [Fine-grained Token](https://github.com/settings/personal-access-tokens/new)
   nur für `Rapporte-` mit *Contents: Read and write* anlegen und in der App unter
   *Einstellungen* eintragen. Der Token bleibt nur auf dem Handy.

## Lokal ausprobieren

```sh
python3 -m http.server 8000
```

Dann <http://localhost:8000> öffnen.
