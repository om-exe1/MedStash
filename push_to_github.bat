@echo off
title Push MedStash to GitHub
cd /d "%~dp0"
echo ========================================================
echo   Pushing MedStash to https://github.com/om-exe1/MedStash
echo ========================================================
echo.
git push -u origin main
echo.
if %errorlevel% equ 0 (
    echo ========================================================
    echo   SUCCESS! MedStash is live on GitHub:
    echo   https://github.com/om-exe1/MedStash
    echo ========================================================
) else (
    echo ========================================================
    echo   If prompted, sign in via browser to authorize Git.
    echo ========================================================
)
echo.
pause
