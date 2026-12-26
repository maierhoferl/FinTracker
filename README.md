# FinTracker

Lokale Finanzübersicht für die Familie. Daten liegen verschlüsselt im Ordner `data/` und verlassen dieses Gerät nicht.

## Starten

`start.command` doppelklicken. Der Browser öffnet http://localhost:4747. Das Terminalfenster offen lassen, solange die App läuft.
Voraussetzung: Node.js 22 oder neuer. Alternativ: `node server.mjs`.

## Für Angehörige

1. Zuerst die gedruckte Notfallmappe lesen. Sie enthält Schritte, Kontakte und alle Vermögenswerte.
2. Für die App: `start.command` öffnen, Passwort eingeben, links „Notfall“ wählen. Zugangsdaten stehen unter „Passwörter“.
3. Anderes Gerät: Diesen Ordner kopieren, starten, „Sicherung einspielen“ wählen und die Sicherungsdatei öffnen.

Ohne Passwort lassen sich die Daten nicht wiederherstellen.

## Sicherung

- Der erste Stand jedes Tages mit Änderungen bleibt in `data/backups/` (90 Stück). Auch diese Dateien lassen sich einspielen.
- Zusätzlich regelmäßig unter Einstellungen eine verschlüsselte Sicherung auf einen USB-Stick laden.

## Was geht ins Internet?

| Quelle | Zweck | Gesendet wird |
|---|---|---|
| Yahoo Finance (inoffizielle Schnittstelle) | Aktien, ETFs, Fonds, Suche | Börsensymbol, Suchtext |
| frankfurter.dev (EZB-Kurse) | Währungen | Datum |
| gold-api.com | Gold, Silber, Platin, Palladium | Metall |
| SNB, Eurostat | Immobilienpreisindizes | Region, Objektart |

Beträge, Stückzahlen, Namen, Kommentare und Passwörter werden nie gesendet. Fällt eine Quelle aus, bleibt der letzte Wert stehen.

## Prüfen

`node test.mjs`
