@echo off
cd /d "%~dp0backend"
if not exist config.json copy config.example.json config.json >nul
python server.py
pause
