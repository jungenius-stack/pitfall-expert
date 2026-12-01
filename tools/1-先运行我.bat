@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "安装.ps1" (
  echo 找不到 安装.ps1
  echo 请确认：这个文件和 安装.ps1 在同一个文件夹里。
  pause
  exit /b 1
)

echo.
echo ============================================
echo   踩坑专家 · 正在安装，请等一会儿
echo ============================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0安装.ps1"

echo.
echo 安装程序已结束。上面如果显示「全部完成」，就可以关掉这个窗口了。
pause
