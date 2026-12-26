#!/bin/zsh -l
# Doppelklick startet FinTracker. Dieses Fenster offen lassen; Schließen beendet die App.
cd "${0:A:h}"
NODE=runtime/node-mac-arm64
# Intel-Macs oder fehlende Beilage: installiertes Node verwenden.
[[ $(uname -m) == arm64 && -x $NODE ]] || NODE=node
if ! command -v $NODE >/dev/null; then
  echo "Node.js fehlt. Bitte von https://nodejs.org installieren (Version 22 oder neuer)."; read -k1; exit 1
fi
(sleep 1; open "http://localhost:4747") &
$NODE server.mjs
