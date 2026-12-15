@echo off
rem Native messaging host launcher (Windows). Chrome starts this; the work is done in host.ps1.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0host.ps1"
exit /b 0
