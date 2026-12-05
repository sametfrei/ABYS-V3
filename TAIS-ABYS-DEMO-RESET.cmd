@echo off
setlocal
rem YALNIZCA DEMO: eski TAIS gosterim verisini sifirlar; normal ABYS kullanimi icin gerekmez.
set "SCRIPT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%scripts\windows\reset-tais.ps1"
set "EXIT_CODE=%ERRORLEVEL%"
pause
exit /b %EXIT_CODE%
