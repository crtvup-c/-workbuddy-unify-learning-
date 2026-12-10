@echo off
set "NODE=%LOCALAPPDATA%\unify-auth\bin\node.exe"
if not exist "%NODE%" (
  echo Missing bundled Node at %NODE%. Run install-cli.cmd first. 1>&2
  exit /b 2
)
"%NODE%" "%~dp0upload-media.mjs" %*
exit /b %ERRORLEVEL%
