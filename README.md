# FinTracker

Lokale Finanzübersicht für die Familie. Daten liegen verschlüsselt im Ordner `data/` und verlassen dieses Gerät nicht.

## Für welche Länder?

FinTracker funktioniert in allen Ländern: Konten, Wertpapiere, Immobilien, Kredite, Renten, Versicherungen, Dokumente, Zugänge und die Notfallmappe sind nicht an ein Land gebunden. Einträge sind in 15 Währungen möglich, die Gesamtübersicht in CHF, EUR oder USD. Die Oberfläche ist auf Deutsch.

Zusätzlich gibt es Funktionen speziell für die Schweiz und Österreich:

- **Schweiz:** AHV, Pensionskasse (2. Säule), Säule 3a, Immobilienwerte nach SNB-Preisindex
- **Österreich:** Pensionskonto, Vorsorgekasse (Abfertigung neu), Immobilienwerte nach Eurostat-Preisindex
- **Notfall-Checkliste:** Die Vorlage nennt Stellen und Fristen für Genf und Österreich. In anderen Ländern und Kantonen die Schritte anpassen.

Überall sonst: bei Pensionen „Andere Rente“ und bei Immobilien „Nicht fortschreiben“ wählen.

## Starten

Von GitHub geladen, braucht FinTracker Node.js 22 oder neuer. Es liegt nicht im Repository.

1. Node.js von https://nodejs.org installieren.
2. Auf GitHub „Code“ → „Download ZIP“ wählen und entpacken.
3. Starten:
   - **Mac:** `start.command` doppelklicken. Der Browser öffnet sich von selbst.
   - **Windows:** Im FinTracker-Ordner ein Terminal öffnen, `node server.mjs` eingeben und dann http://localhost:4747 im Browser öffnen.

Das Terminalfenster offen lassen, solange die App läuft.

### Ohne Installation, zum Beispiel für Angehörige

Mit Node.js im Ordner `runtime/` startet FinTracker per Doppelklick auf `start.bat` (Windows) oder `start.command` (Mac mit Apple-Chip), ohne dass etwas installiert werden muss. Macs mit Intel-Chip brauchen immer ein installiertes Node.js.

Dateien von https://nodejs.org/dist/ (zuletzt v26.15.1): `win-x64/node.exe` als `runtime/node.exe`, `bin/node` aus `node-…-darwin-arm64.tar.gz` als `runtime/node-mac-arm64`.

Der ganze Ordner lässt sich auf einen USB-Stick kopieren. Kopien gleichen sich nicht ab: eine als Original festlegen.

## Für Angehörige

1. Zuerst die gedruckte Notfallmappe lesen. Sie enthält Schritte, Kontakte und alle Vermögenswerte.
2. Für die App auf dem eingerichteten Computer: `start.bat` (Windows) oder `start.command` (Mac) öffnen, Passwort eingeben, links „Notfall“ wählen. Zugangsdaten stehen unter „Passwörter“, Unterlagen unter „Dokumente“.
3. Anderes Gerät: Den ganzen Ordner samt `runtime/` kopieren, starten, „Sicherung einspielen“ wählen und die Sicherungsdatei öffnen.

Ohne Passwort lassen sich die Daten nicht wiederherstellen.

Eine Seite dazu druckt „Notfall“ → „Anleitung zum Einloggen“ (Computer, Ordner, Passwort). Passwörter kommen nur auf das Papier und werden dabei nicht gespeichert.

## Dokumente

PDFs, Bilder und andere Dateien (bis 49 MB) lassen sich unter „Dokumente“ oder direkt bei einem Konto oder Vertrag ablegen. Jede Datei liegt einzeln verschlüsselt in `data/files/`. PDFs und gängige Bilder öffnen sich in der App, alles andere per Download. Heruntergeladene Kopien sind nicht verschlüsselt.

## Logins

Jedes Konto, jeder Vertrag und jede Zahlung hat einen Abschnitt „Login“ mit Internetadresse und Zugangsdaten. Standard ist der Passwort-Manager (einmal unter „Passwörter“ eintragen), wahlweise speichert FinTracker das Passwort selbst. Einmal eingegeben, erscheint der Zugang beim Eintrag, in den Listen („Anmelden“) und unter „Passwörter“. Wertpapiere übernehmen den Login ihres Depots.

## Sicherung

- Die heruntergeladene Sicherung enthält alle Dokumente. Die Tagesstände in `data/backups/` enthalten nur die Angaben dazu, die Dateien selbst liegen in `data/files/`.
- Der erste Stand jedes Tages mit Änderungen bleibt in `data/backups/` (90 Stück). Auch diese Dateien lassen sich einspielen.
- Zusätzlich regelmäßig unter Einstellungen eine verschlüsselte Sicherung auf einen USB-Stick laden.

## Was geht ins Internet?

| Quelle | Zweck | Gesendet wird |
|---|---|---|
| Yahoo Finance (inoffizielle Schnittstelle) | Aktien, ETFs, Fonds, Suche | Börsensymbol, Suchtext |
| frankfurter.dev (EZB-Kurse) | Währungen | Datum |
| gold-api.com | Gold, Silber, Platin, Palladium | Metall |
| SNB, Eurostat | Immobilienpreisindizes | Region, Objektart |

Beträge, Stückzahlen, Namen, Kommentare, Dokumente und Passwörter werden nie gesendet. Fällt eine Quelle aus, bleibt der letzte Wert stehen.

## Prüfen

`node test.mjs`
