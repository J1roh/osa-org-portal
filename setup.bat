@echo off
rem One-time setup on a new computer: installs packages, creates the database and the default accounts.
rem Safe to run again: existing data is kept. Needs Node.js and XAMPP (C:\xampp).
setlocal
cd /d "%~dp0"

where node >nul 2>&1 || (echo Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again. & pause & exit /b 1)

if not exist .env (
  copy .env.example .env >nul
  echo Created .env from .env.example. Fill in the passwords in it, save, then run setup.bat again.
  notepad .env
  pause & exit /b 1
)

echo [1/4] Installing packages...
call npm install || (echo npm install failed. & pause & exit /b 1)

echo [2/4] Starting MySQL...
call start-mysql.bat || (pause & exit /b 1)

echo [3/4] Creating the database and tables...
call npm run migrate || (echo Migration failed. & pause & exit /b 1)
call npm run db:user || (echo Could not create the app's database login. Check DB_USER and DB_PASSWORD in .env. & pause & exit /b 1)

echo [4/4] Adding admin accounts, roles and settings...
node server/seed.js --empty || (echo Seed failed. & pause & exit /b 1)

echo.
echo Setup done. Start the portal with run.bat.
echo For sample organizations and posts, run seed-data.bat.
pause
