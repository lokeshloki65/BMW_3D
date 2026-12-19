@echo off
cd /d "%~dp0"
echo Starting BMW 3D Interactive Showroom on http://127.0.0.1:5180/ ...
start "" "http://127.0.0.1:5180/"
node serve.mjs
pause
