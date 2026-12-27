# FinTracker

Lokale Finanzübersicht für die Familie. Daten liegen verschlüsselt im Ordner `data/` und verlassen dieses Gerät nicht.

## Starten

- **Windows:** `start.bat` doppelklicken.
- **Mac:** `start.command` doppelklicken.

Node.js liegt in `runtime/` bei, es muss nichts installiert werden. Ausnahme: Macs mit Intel-Chip brauchen Node.js 22 oder neuer von https://nodejs.org.

Der Browser öffnet http://localhost:4747. Das Terminalfenster offen lassen, solange die App läuft. Alternativ: `node server.mjs`.

Der ganze Ordner lässt sich auf einen USB-Stick kopieren. Kopien gleichen sich nicht ab: eine als Original festlegen.
`runtime/` ist nicht in Git. Neu beschaffen von https://nodejs.org/dist/ (zuletzt v26.15.1): `win-x64/node.exe` als `runtime/node.exe`, `bin/node` aus `node-…-darwin-arm64.tar.gz` als `runtime/node-mac-arm64`.

## Für Angehörige

1. Zuerst die gedruckte Notfallmappe lesen. Sie enthält Schritte, Kontakte und alle Vermögenswerte.
2. Für die App: `start.bat` (Windows) oder `start.command` (Mac) öffnen, Passwort eingeben, links „Notfall“ wählen. Zugangsdaten stehen unter „Passwörter“, Unterlagen unter „Dokumente“.
3. Anderes Gerät: Diesen Ordner kopieren, starten, „Sicherung einspielen“ wählen und die Sicherungsdatei öffnen.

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
