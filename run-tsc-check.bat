@echo off
cd /d "c:\Projekter\gsb-bode-kasse"
npx tsc --noEmit 2>&1
echo.
echo Exit Code: %ERRORLEVEL%
