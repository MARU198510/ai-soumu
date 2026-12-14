@echo off
chcp 65001 > nul
cd /d "%~dp0"
where node > nul 2>&1
if errorlevel 1 (
  echo.
  echo [AI-Soumu] Node.js is not installed.
  echo Please install the LTS version from https://nodejs.org/ and run this file again.
  start "" https://nodejs.org/ja/download
  pause
  exit /b 1
)
node scripts\local-start.mjs --create-db --check
pause
