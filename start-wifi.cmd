@echo off
title Flight Simulator - Wi-Fi
cd /d "%~dp0"
node server.mjs --lan
pause
