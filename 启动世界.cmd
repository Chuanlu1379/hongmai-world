@echo off
rem Launcher for "Yijian Zhi World" static site (serves ./web on http://127.0.0.1:8765/)
cd /d "%~dp0web"
start "" "http://127.0.0.1:8765/"
python -m http.server 8765 --bind 127.0.0.1
