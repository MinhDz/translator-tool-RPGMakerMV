@echo off
chcp 65001 >nul
title RPG Maker MV Dialogue Translator Tool
echo =============================================================
echo   Khoi dong RPG Maker MV Dialogue Translator Tool...
echo   Trinh duyet se tu dong mo tai: http://localhost:3456
echo =============================================================
start "" "http://localhost:3456"
node "%~dp0translator-tool\server.js"
pause
