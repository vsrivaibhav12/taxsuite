@echo off
setlocal
cd /d "%~dp0"

title SVMD TaxSuite - Stop

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  pause
  exit /b 1
)

echo Stopping SVMD TaxSuite services...
node scripts/dev-auth.mjs down
node scripts/dev-db.mjs down

echo.
echo Press any key to close this window...
pause >nul
