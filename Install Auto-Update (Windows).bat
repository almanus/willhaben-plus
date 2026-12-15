@echo off
rem Double-click to enable one-click and automatic updates (Windows).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0updater\install-windows.ps1" %*
pause
