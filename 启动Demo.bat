@echo off
setlocal DisableDelayedExpansion
where node.exe >nul 2>&1
if errorlevel 1 goto node_required
node.exe -e "if (Number(process.versions.node.split('.')[0]) < 18) process.exit(1)"
if errorlevel 1 goto node_required
node.exe "%~dp0launch.mjs"
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0

:node_required
echo Node.js 18 or newer is required. Install or update Node.js and try again.
pause
exit /b 1
