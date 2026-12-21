@echo off
setlocal
title Building Koma Windows EXE...

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js was not found. Please install Node.js LTS from https://nodejs.org/ and run this script again.
  pause
  exit /b 1
)

echo Installing dependencies...
call npm install --legacy-peer-deps --no-audit --no-fund
if %errorlevel% neq 0 (
  echo Dependency install failed.
  pause
  exit /b 1
)

echo Building Koma Windows EXE files...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm run desktop:exe
if %errorlevel% neq 0 (
  echo Build failed.
  pause
  exit /b 1
)

echo.
echo Done! Opening the release folder with your .exe files...
explorer "%~dp0release"
pause
