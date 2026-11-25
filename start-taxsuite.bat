@echo off
setlocal
cd /d "%~dp0"

title SVMD TaxSuite - Launcher

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH. Install Node.js 22.12 or later and try again.
  pause
  exit /b 1
)

echo Starting SVMD TaxSuite (embedded PostgreSQL, dev IdP, API, and Web UI)...
echo.

node scripts/dev-auth.mjs up
if errorlevel 1 (
  echo.
  echo [ERROR] SVMD TaxSuite failed to start. Check the output above or logs in .dev\dev-auth\logs\
  pause
  exit /b 1
)

echo.
echo Opening http://127.0.0.1:3000/sign-in in your browser...
start "" "http://127.0.0.1:3000/sign-in"

echo.
echo SVMD TaxSuite is running in the background.
echo Double-click stop-taxsuite.bat when you want to shut down all services.
echo.
echo Press any key to close this window...
pause >nul
