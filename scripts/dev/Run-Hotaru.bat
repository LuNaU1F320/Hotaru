@echo off
title Hotaru - Tauri Desktop
cd /d "%~dp0..\.."

echo ========================================================
echo   Hotaru - Native Tauri v2 Desktop Application
echo ========================================================
echo.

set "PATH=%USERPROFILE%\.cargo\bin;C:\Program Files\nodejs;%PATH%"

if exist "src-tauri\target\release\hotaru.exe" (
    echo [Starting] Native Tauri Release Binary...
    start "" "src-tauri\target\release\hotaru.exe"
    goto :eof
)

where link.exe >nul 2>nul
if errorlevel 1 (
    set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
    if exist "%VSWHERE%" (
        for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
            if exist "%%i\VC\Auxiliary\Build\vcvars64.bat" (
                call "%%i\VC\Auxiliary\Build\vcvars64.bat" >nul
            )
        )
    )
)

echo [Starting] Tauri Development Mode (npm run tauri:dev)...
call npm.cmd run tauri:dev
