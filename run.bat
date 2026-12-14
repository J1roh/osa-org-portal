@echo off
rem Starts the portal: MySQL first, then the web server, then opens it in the browser.
rem Close this window (or press Ctrl+C) to stop the portal.
setlocal
cd /d "%~dp0"

if not exist node_modules (echo Run setup.bat first. & pause & exit /b 1)
call start-mysql.bat || (pause & exit /b 1)

echo Starting the portal on http://localhost:5173 ...
start "" cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:5173"
node server/index.js
pause
