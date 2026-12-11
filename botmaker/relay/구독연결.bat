@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 공방 봇 만들기 - 내 구독 연결

where claude >nul 2>nul
if %errorlevel% neq 0 if not exist "%USERPROFILE%\.local\bin\claude.exe" (
    echo.
    echo [안내] Claude Code가 아직 없어요. Claude 구독으로 쓰려면:
    echo   1. 시작 메뉴에서 PowerShell 을 열고 아래 한 줄을 붙여 넣어 실행
    echo      irm https://claude.ai/install.ps1 ^| iex
    echo   2. PowerShell 에 claude 를 입력하고 내 Claude 계정으로 로그인
    echo   3. 이 창을 닫고 구독연결.bat 를 다시 실행
    echo   ^(ChatGPT 구독^(Codex^)만 쓸 거면 무시해도 돼요^)
    echo.
)

where node >nul 2>nul
if %errorlevel%==0 (
    node subscription-relay.js
    goto end
)
set "DUSK_EXE=%LOCALAPPDATA%\Programs\Dusk Studio\Dusk Studio.exe"
if exist "%DUSK_EXE%" (
    set "ELECTRON_RUN_AS_NODE=1"
    "%DUSK_EXE%" subscription-relay.js
    goto end
)
echo Node.js 가 없어요. https://nodejs.org 에서 LTS 를 설치한 뒤 다시 실행해 주세요.

:end
echo.
echo 연결 프로그램이 꺼졌어요.
pause
