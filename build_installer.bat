@echo off
setlocal
REM Build script for Sugar Control (Python/Flet)
REM Produces the onefile exe (via flet pack, which bundles flet-desktop)
REM and the NSIS installer.

set PROJECT_DIR=%~dp0
set DIST_DIR=%PROJECT_DIR%dist
set APP_EXE=Sugar Control.exe
set RELEASES_DIR=%PROJECT_DIR%releases
set NSIS_AVAILABLE=0

if not exist "%PROJECT_DIR%version.txt" (
    echo ERROR: version.txt not found
    exit /b 1
)

set /p APP_VERSION=<"%PROJECT_DIR%version.txt"
if not defined APP_VERSION (
    echo ERROR: version.txt is empty
    exit /b 1
)

if not exist "%RELEASES_DIR%" mkdir "%RELEASES_DIR%"

cd /d "%PROJECT_DIR%"

echo ==========================================
echo Building Sugar Control v%APP_VERSION%
echo ==========================================

REM Prefer project virtual environment when present
if exist "%PROJECT_DIR%.venv\Scripts\flet.exe" (
    set "PATH=%PROJECT_DIR%.venv\Scripts;%PATH%"
) else (
    where flet >nul 2>nul
    if errorlevel 1 (
        set "PATH=%APPDATA%\Python\Python314\Scripts;%PATH%"
    )
)

REM clinical.py is imported by sugar_control_flet.py; PyInstaller (via
REM flet pack) follows the import and bundles the module automatically.
if not exist "%PROJECT_DIR%clinical.py" (
    echo ERROR: clinical.py not found
    exit /b 1
)

echo.
echo [1/3] Packaging executable with flet pack...
flet pack sugar_control_flet.py -n "Sugar Control" -i icon.ico --product-name "Sugar Control" --product-version "%APP_VERSION%" --company-name "CASR-Solutions" --copyright "Copyright (c) 2026 CASR-Solutions" -y
if errorlevel 1 (
    echo ERROR: flet pack failed
    exit /b 1
)

if not exist "%DIST_DIR%\%APP_EXE%" (
    echo ERROR: "%DIST_DIR%\%APP_EXE%" not found
    exit /b 1
)

REM The NSIS script reads the exe from the project root
copy /y "%DIST_DIR%\%APP_EXE%" "%PROJECT_DIR%%APP_EXE%" >nul

echo.
echo [2/3] Building NSIS installer...
if exist "%ProgramFiles(x86)%\NSIS\makensis.exe" set "PATH=%ProgramFiles(x86)%\NSIS;%PATH%"
where makensis >nul 2>nul
if errorlevel 1 (
    echo WARNING: NSIS compiler missing from PATH
    echo Install NSIS from https://nsis.sourceforge.io/Download
    goto :done
)

makensis /INPUTCHARSET UTF8 /DAPP_VERSION=%APP_VERSION% sugar_control_installer.nsi
if errorlevel 1 (
    echo ERROR: NSIS build failed
    exit /b 1
)
set NSIS_AVAILABLE=1

:done
echo.
echo ==========================================
echo Build complete!
echo ==========================================
echo Executable: %PROJECT_DIR%\%APP_EXE%
if "%NSIS_AVAILABLE%"=="1" echo Installer:  %RELEASES_DIR%\Sugar Control Setup %APP_VERSION%.exe
echo ==========================================
endlocal
