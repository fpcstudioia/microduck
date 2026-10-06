@echo off
setlocal
title Duck Lab
cd /d "%~dp0lab"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)"
if errorlevel 1 goto oldnode

if not exist node_modules\ (
  echo.
  echo  Installing Duck Lab. This happens only the first time and takes a minute or two.
  echo.
  call npm install --no-fund --no-audit
  if errorlevel 1 goto failed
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
