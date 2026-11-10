@rem @title        MotionToolkit installer (launcher)
@rem @version      0.2.0
@rem @author       La Gia Huy
@rem @since        2026-11-10
@rem @updated      2026-11-10
@rem @engine       Windows batch (cmd.exe)
@rem @target       Windows
@rem @about        Runs install.ps1 to install the MotionToolkit After Effects extension (double-click = standalone copy).
@rem               The copy replaces the previous install completely and removes old ScriptUI MotionToolkit_v* scripts.
@rem
@echo off
rem Installs the MotionToolkit After Effects extension by running install.ps1.
rem Close After Effects first: the previous install is removed and replaced.
rem   install.bat            standalone copy, e.g. for colleagues (same as -Copy; also what double-clicking does)
rem   install.bat -Uninstall remove the extension
rem To link this folder for development (edits apply after reopening the panel),
rem run install.ps1 directly without -Copy.

setlocal
set "ARGS=%*"
if "%ARGS%"=="" set "ARGS=-Copy"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %ARGS%
if errorlevel 1 (
    echo.
    echo Installation failed.
) else (
    echo.
    echo Done. Start After Effects again.
)

echo.
pause
