@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 공방 봇 만들기 - 폰에서 내 구독 쓰기

if /i "%~1"=="--new-code" set "NEWCODE=--new-code"

where node >nul 2>nul
if %errorlevel%==0 (
    node subscription-relay.js --phone %NEWCODE%
    goto end
)
set "DUSK_EXE=%LOCALAPPDATA%\Programs\Dusk Studio\Dusk Studio.exe"
if exist "%DUSK_EXE%" (
    set "ELECTRON_RUN_AS_NODE=1"
    "%DUSK_EXE%" subscription-relay.js --phone %NEWCODE%
    goto end
)
echo Node.js 가 없어요. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행해 주세요.

:end
echo.
echo 연결 프로그램이 꺼졌어요.
pause
