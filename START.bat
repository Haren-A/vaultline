@echo off
REM Double-click this file to start Vaultline. It does every step for you.
title Vaultline
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed.
  echo   Install the "LTS" version from https://nodejs.org, then double-click START.bat again.
  echo.
  pause
  exit /b 1
)
node scripts\start.mjs
echo.
pause
