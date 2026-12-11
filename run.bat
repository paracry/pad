
@echo off
setlocal
cd /d "%~dp0"

set "APP=%CD%\index.html"
if not exist "%APP%" (
  echo index.html not found in: %CD%
  pause
  exit /b 1
)

set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

set "URL=file:///%APP:\=/%"
set "PROFILE=%TEMP%\ashpad-app-profile"

if exist "%EDGE%" (
  start "" "%EDGE%" --app="%URL%" --user-data-dir="%PROFILE%" --allow-file-access-from-files --disable-pinch --overscroll-history-navigation=0
  exit /b 0
)

if exist "%CHROME%" (
  start "" "%CHROME%" --app="%URL%" --user-data-dir="%PROFILE%" --allow-file-access-from-files --disable-pinch --overscroll-history-navigation=0
  exit /b 0
)

echo Edge/Chrome not found. Opening index.html normally.
start "" "%APP%"
