@echo off
rem Adds sample data to the portal WITHOUT deleting anything. Safe to run more than once:
rem rows that already exist are skipped, so nothing is duplicated or overwritten.
rem Needs XAMPP MySQL running.
setlocal
cd /d "%~dp0"

echo SEED adds sample data on top of what is there now. Nothing is deleted.
echo   1  Demo data: CS3, KDT, CFF with a few posts and activities
echo   2  Demo data + QA posts (SCITC, GDG, 12 Facebook posts)
set /p PICK=Type 1 or 2 (anything else cancels):
if "%PICK%"=="1" (node server/seed.js) else if "%PICK%"=="2" (node server/seed.js --qa) else (echo Cancelled. & pause & exit /b 1)
if errorlevel 1 (echo Seed failed. & pause & exit /b 1)

echo.
echo Done.
pause
