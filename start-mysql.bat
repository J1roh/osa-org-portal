@echo off
rem Makes sure XAMPP's MySQL is running on port 3306. Used by setup.bat and run.bat.
set MYSQL=C:\xampp\mysql\bin
if not exist "%MYSQL%\mysqld.exe" (echo XAMPP MySQL was not found at %MYSQL%. Install XAMPP to C:\xampp first. & exit /b 1)

rem Another MariaDB/MySQL Windows service on port 3306 blocks XAMPP (the portal then cannot sign in).
for %%s in (MariaDB MySQL MySQL80) do (
  sc query %%s 2>nul | find "RUNNING" >nul && (
    echo The Windows service "%%s" is using port 3306, so XAMPP MySQL cannot run.
    echo Stop it: open Services, find "%%s", click Stop and set Startup type to Manual.
    echo Or run this in an Administrator Command Prompt:  net stop %%s
    exit /b 1
  )
)

"%MYSQL%\mysql.exe" -u root -e "SELECT 1" >nul 2>&1 && exit /b 0
echo Starting XAMPP MySQL...
start "XAMPP MySQL" /min "%MYSQL%\mysqld.exe" --defaults-file="%MYSQL%\my.ini" --standalone
for /l %%i in (1,1,20) do (
  "%MYSQL%\mysql.exe" -u root -e "SELECT 1" >nul 2>&1 && (echo MySQL is running. & exit /b 0)
  timeout /t 1 /nobreak >nul
)
echo MySQL did not start. Open the XAMPP Control Panel and start MySQL there to see the error.
exit /b 1
