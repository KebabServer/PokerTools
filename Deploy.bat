@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm are required for the local build. Install Node.js 24 and reopen this terminal.
  pause
  exit /b 1
)
call npm run pages:push
set "result=%errorlevel%"
if not "%result%"=="0" (
  echo.
  echo Deployment failed with exit code %result%. Review the error above. No successful deployment has been confirmed.
  pause
  exit /b %result%
)
echo.
echo Compiled site pushed to main. Check GitHub Pages is set to main /docs.
pause
exit /b 0
