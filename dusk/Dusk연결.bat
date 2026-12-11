@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Dusk Studio - RunPod 공방 연결기

if /i "%~1"=="--setup" del /q gongbang-dusk.json 2>nul

if exist gongbang-dusk.json goto run
echo.
echo 처음 한 번만 물어봐요.
echo 런팟 공방 주소(예: https://abc123xyz-8080.proxy.runpod.net) 또는 Pod ID만 넣어도 돼요.
set /p "GONGBANG_URL=공방 주소: "
set /p "GONGBANG_PASSWORD=공방 비밀번호(GONGBANG_PASSWORD): "
echo.

:run
where node >nul 2>nul
if %errorlevel%==0 (
    node gongbang-dusk-relay.js
    goto end
)
set "DUSK_EXE=%LOCALAPPDATA%\Programs\Dusk Studio\Dusk Studio.exe"
if not exist "%DUSK_EXE%" (
    echo Dusk Studio.exe 를 기본 설치 위치에서 찾지 못했어요.
    echo 압축판^(zip^)을 쓰면 Dusk Studio.exe 를 이 창에 끌어다 놓고 Enter 를 눌러 주세요.
    set /p "DUSK_EXE=Dusk Studio.exe 경로: "
)
set "DUSK_EXE=%DUSK_EXE:"=%"
set "ELECTRON_RUN_AS_NODE=1"
"%DUSK_EXE%" gongbang-dusk-relay.js

:end
echo.
echo 연결기가 꺼졌어요.
pause
