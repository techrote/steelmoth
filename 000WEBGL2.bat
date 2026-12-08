@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Steel Moth - WebGL2 Compatibility Evaluator
if not exist "steelmoth-evaluator.exe" (
  echo Extract the complete evaluator ZIP before starting 000WEBGL2.bat.
  echo steelmoth-evaluator.exe must be beside this launcher.
  pause
  exit /b 1
)
"%~dp0steelmoth-evaluator.exe" -backend webgl2
set "STEELMOTH_EXIT=%ERRORLEVEL%"
if not "%STEELMOTH_EXIT%"=="0" pause
exit /b %STEELMOTH_EXIT%
