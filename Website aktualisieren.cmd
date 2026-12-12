@echo off
setlocal
title Website aktualisieren - Christine Guttmann
cd /d "%~dp0"

echo.
echo   Neueste Version der Website wird von GitHub geholt...
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo   FEHLER: Git ist nicht installiert.
  echo   Git gibt es hier: https://git-scm.com/download/win
  echo.
  pause
  exit /b 1
)

git diff --quiet HEAD -- 2>nul
if errorlevel 1 (
  echo   HINWEIS: Es gibt noch nicht veroeffentlichte Aenderungen.
  echo   Sie bleiben erhalten, solange sie nicht dieselben Stellen betreffen.
  echo.
)

git pull --ff-only
if errorlevel 1 (
  echo.
  echo   FEHLER: Aktualisieren hat nicht geklappt - es wurde nichts veraendert.
  echo.
  echo   Meist hilft: "Website bearbeiten" starten und die eigenen
  echo   Aenderungen zuerst veroeffentlichen oder verwerfen, dann diese
  echo   Datei erneut doppelklicken. Sonst bitte Bescheid geben und die
  echo   Meldung oben mitschicken.
  echo.
  pause
  exit /b 1
)

echo.
echo   Fertig: Die Website ist auf dem neuesten Stand.
echo.
pause
