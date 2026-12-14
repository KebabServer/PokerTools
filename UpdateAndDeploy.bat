@echo off
setlocal
cd /d "%~dp0"
echo Updating PokerTools from main...
git pull --ff-only origin main
if errorlevel 1 goto failed
echo.
echo Installing dependencies from package-lock.json...
call npm ci
if errorlevel 1 goto failed
echo.
echo Building and publishing PokerTools...
call "%~dp0Deploy.bat"
exit /b %errorlevel%
:failed
echo.
echo Update failed. Deployment was not started. Review the error above.
pause
exit /b 1
