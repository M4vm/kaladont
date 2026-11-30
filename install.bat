@echo off
setlocal
title Kaladont setup
cd /d "%~dp0"

echo.
echo  Kaladont setup
echo  ==============
echo.

rem ---- 1. Node.js -------------------------------------------------------
where node >nul 2>nul
if not errorlevel 1 goto have_node

rem Node may be installed but not on PATH in this window yet.
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
  goto have_node
)

echo Node.js is not installed. It is needed to run the game server.
where winget >nul 2>nul
if errorlevel 1 goto manual_node

choice /c YN /m "Install Node.js LTS now with winget"
if errorlevel 2 goto manual_node
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto manual_node
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto manual_node
goto have_node

:manual_node
echo.
echo Please install Node.js LTS from https://nodejs.org
echo then run install.bat again.
echo.
pause
exit /b 1

:have_node
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo [ok] Node.js %NODEVER%

rem ---- 2. Game dependencies --------------------------------------------
echo.
echo Installing game files (this can take a minute)...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo npm install failed. Check your internet connection and try again.
  pause
  exit /b 1
)
echo [ok] Dependencies installed

rem ---- 3. Done ----------------------------------------------------------
echo.
echo Setup complete. Run start.bat to start the server, stop.bat to stop it.
echo.
choice /c YN /m "Start the server now"
if errorlevel 2 exit /b 0
call "%~dp0start.bat"
