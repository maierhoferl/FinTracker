#!/bin/zsh -l
# Doppelklick startet FinTracker. Dieses Fenster offen lassen; Schließen beendet die App.
cd "${0:A:h}"
if ! command -v node >/dev/null; then
  echo "Node.js fehlt. Bitte von https://nodejs.org installieren (Version 22 oder neuer)."; read -k1; exit 1
fi
(sleep 1; open "http://localhost:4747") &
node server.mjs
