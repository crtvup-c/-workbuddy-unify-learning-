@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "SKILL_DIR=%%~fI"
call "%SKILL_DIR%\install-cli.cmd"
if errorlevel 1 exit /b %ERRORLEVEL%
set "NODE=%LOCALAPPDATA%\unify-auth\bin\node.exe"
if not exist "%NODE%" (
  echo 安装未完成：缺少 %NODE% 1>&2
  exit /b 2
)
"%NODE%" "%SCRIPT_DIR%upload-media.mjs" %*
exit /b %ERRORLEVEL%
