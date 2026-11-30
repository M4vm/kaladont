@echo off
title Kaladont server
cd /d "%~dp0"
set PORT=47321

rem Already running?
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 1 }"
if errorlevel 1 (
  echo Kaladont is already running on port %PORT%.
  echo Run stop.bat first if you want to restart it.
  pause
  exit /b
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies...
  call npm install
)

echo Close this window or run stop.bat to stop the server.
node server.js
pause
