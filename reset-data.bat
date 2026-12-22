@echo off
rem Wipes the osa_portal database and uploaded files, then loads the data you pick.
rem A backup of both is kept in database\backups first, so a reset can be undone.
rem Needs XAMPP MySQL running. The DB name matches DB_NAME in .env.
setlocal
cd /d "%~dp0"
set MYSQL=C:\xampp\mysql\bin
set DB=osa_portal

echo RESET deletes ALL portal data (organizations, posts, members, files). What should it load after?
echo   1  Empty portal: admin accounts, roles and settings only
echo   2  Demo data: CS3, KDT, CFF with a few posts and activities
echo   3  Demo data + QA posts (SCITC, GDG, 12 Facebook posts)
echo   4  ENTIRE DATABASE: everything deleted except the superadmin account
set /p PICK=Type 1, 2, 3 or 4 (anything else cancels):
if "%PICK%"=="1" (set SEED=node server/seed.js --empty) else if "%PICK%"=="2" (set SEED=node server/seed.js) else if "%PICK%"=="3" (set SEED=node server/seed.js --qa) else if "%PICK%"=="4" (set SEED=node server/seed.js --bare) else (echo Cancelled. & pause & exit /b 1)
set /p OK=Type YES to delete everything and continue:
if /i not "%OK%"=="YES" (echo Cancelled. & pause & exit /b 1)

for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd-HHmmss"') do set TS=%%t
if not exist database\backups mkdir database\backups

echo Backing up the database...
"%MYSQL%\mysqldump.exe" -u root --single-transaction --routines --triggers %DB% > "database\backups\%DB%-%TS%-before-reset.sql" || (echo Backup failed, nothing was deleted. & pause & exit /b 1)
echo Moving uploaded files to database\backups\uploads-%TS% ...
if exist uploads move uploads "database\backups\uploads-%TS%" >nul || (echo Could not move uploads, is a file open? Nothing was deleted. & pause & exit /b 1)
mkdir uploads

echo Resetting the database...
"%MYSQL%\mysql.exe" -u root -e "DROP DATABASE IF EXISTS %DB%" || (echo Drop failed. & pause & exit /b 1)
call npm run migrate || (echo Migrate failed. & pause & exit /b 1)
%SEED% || (echo Seed failed. & pause & exit /b 1)

echo.
echo Done. Backup: database\backups\%DB%-%TS%-before-reset.sql and uploads-%TS%
pause
