@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=3000
set HOST=0.0.0.0

set NODE_EXE=node
where node >nul 2>nul
if errorlevel 1 (
  set NODE_EXE=C:\Users\13025\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe
)

echo 正在启动奶泡大冒险： http://127.0.0.1:%PORT%/
start "" "http://127.0.0.1:%PORT%/"
"%NODE_EXE%" server.js
pause
