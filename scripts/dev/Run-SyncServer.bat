@echo off
title Hotaru - Tailscale Sync & MCP Host (:38124)
cd /d "%~dp0..\.."

set PATH=C:\Program Files\nodejs;%PATH%

rem Exposed on all interfaces for Tailscale access; the server enforces a Bearer token in this mode.
if not defined HOST set HOST=0.0.0.0

set TS_IP=127.0.0.1
for /f "tokens=*" %%i in ('tailscale ip -4 2^>nul') do set TS_IP=%%i

echo ========================================================
echo   Hotaru - Tailscale Real-Time Sync ^& MCP Host
echo ========================================================
echo.
echo   Local WebSocket   : ws://127.0.0.1:38124
echo   Tailscale WS URL  : ws://%TS_IP%:38124
echo   REST API URL      : http://%TS_IP%:38124/api/health
echo   MCP HTTP URL      : http://%TS_IP%:38124/mcp
echo   Room              : hotaru-v2
echo.
echo   Auth              : set SYNC_API_TOKEN, or a token is generated
echo                       in .horizon-sync-data\sync-api-token.txt
echo.
echo   Press Ctrl+C to stop the sync server.
echo ========================================================
echo.

node server/sync-server.js
pause
