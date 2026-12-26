@echo off
rem Double-click this file to start the Mako Store server and give it an online address.
title Mako Store server
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 goto found
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if not errorlevel 1 goto found
echo.
echo  The server needs Node.js, which is not installed yet.
echo  1. Open https://nodejs.org in your browser.
echo  2. Download the version marked LTS and install it with the default choices.
echo  3. Double-click this file again.
echo.
pause
exit /b 1

:found
node -e "const [a,b]=process.versions.node.split('.');process.exit(a>22||(a==22&&b>=13)?0:1)"
if not errorlevel 1 goto start
echo.
echo  Your Node.js is too old. Install the version marked LTS from https://nodejs.org and try again.
echo.
pause
exit /b 1

:start
node --disable-warning=ExperimentalWarning server\online.mjs
pause
