@echo off
setlocal
cd /d "%~dp0"
where cargo >nul 2>nul || (echo Rust/Cargo was not found. Install Rust first.& pause & exit /b 1)
cargo tauri build
if errorlevel 1 (echo Build failed.& pause & exit /b 1)
echo Build complete. Check src-tauri\target\release\bundle.
pause
