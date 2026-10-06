@echo off
setlocal
title Duck Lab
cd /d "%~dp0lab"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)"
if errorlevel 1 goto oldnode

rem Install when package-lock.json differs from the last complete install: the
rem first start, an install that was interrupted, or a "git pull" that changed
rem the packages. npm ci installs exactly what the lock file says and never
rem rewrites it, so later pulls stay clean.
fc /b package-lock.json node_modules\.duck-lab-lock >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Installing Duck Lab. The first time takes a minute or two.
  echo.
  call npm ci --no-fund --no-audit
  if errorlevel 1 goto failed
  copy /y package-lock.json node_modules\.duck-lab-lock >nul
)

echo.
echo  Starting Duck Lab. Your browser will open by itself.
echo  Keep this window open while you play. Close it to stop the lab.
echo.
call npm run dev -- --open
if errorlevel 1 goto failed
goto :eof

:nonode
echo.
echo  Duck Lab needs Node.js (free). Install the "LTS" version from https://nodejs.org
echo  then double-click start.bat again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b 1

:oldnode
echo.
echo  Your Node.js is too old for Duck Lab. Install the "LTS" version from https://nodejs.org
echo  then double-click start.bat again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b 1

:failed
echo.
echo  Something went wrong (see the messages above).
echo  The first start needs an internet connection to download the duck.
echo.
pause
exit /b 1
