@echo off
rem Doppelklick startet FinTracker unter Windows. Dieses Fenster offen lassen; Schliessen beendet die App.
chcp 65001 >nul
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo EN: runtime\node.exe is missing. Please copy the whole FinTracker folder.
  echo DE: runtime\node.exe fehlt. Bitte den ganzen FinTracker-Ordner kopieren.
  echo FR: runtime\node.exe est introuvable. Copier tout le dossier FinTracker.
  pause
  exit /b 1
)
start /b cmd /c "ping -n 3 127.0.0.1 >nul & start msedge --app=http://localhost:4747"
"runtime\node.exe" server.mjs
if errorlevel 1 pause
