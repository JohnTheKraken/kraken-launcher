@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Kraken Launcher needs Node.js 20 or newer to run locally.
  echo  Download it free from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

node launcher-server.mjs %*
