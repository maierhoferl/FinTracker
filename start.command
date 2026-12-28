#!/bin/zsh -l
# Doppelklick startet FinTracker. Dieses Fenster offen lassen; Schließen beendet die App.
cd "${0:A:h}"
NODE=runtime/node-mac-arm64
# Intel-Macs oder fehlende Beilage: installiertes Node verwenden.
[[ $(uname -m) == arm64 && -x $NODE ]] || NODE=node
if ! command -v $NODE >/dev/null; then
  echo "EN: Node.js is missing. Please install version 22 or newer from https://nodejs.org."
  echo "DE: Node.js fehlt. Bitte Version 22 oder neuer von https://nodejs.org installieren."
  echo "FR: Node.js est introuvable. Installer la version 22 ou plus récente depuis https://nodejs.org."
  read -k1; exit 1
fi
(sleep 1; open "http://localhost:4747") &
$NODE server.mjs
