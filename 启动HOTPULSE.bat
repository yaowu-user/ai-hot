@echo off
chcp 936 >nul
setlocal EnableExtensions
title HOTPULSE ������
cd /d "%~dp0"

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "LOG=%ROOT%\������־.txt"

echo.
echo   ========================================
echo      HOTPULSE �� AI �ȵ��״�
echo   ========================================
echo.

rem ---------- 0. ��� Node.js ----------
where node >nul 2>nul
if errorlevel 1 (
  echo   [����] û���ҵ� Node.js��
  echo.
  echo   ���Ȱ�װ Node.js 20 ����߰汾��https://nodejs.org
  echo   ��װʱ����Ĭ��ѡ�װ�������˫�����ļ���
  echo.
  pause
  exit /b 1
)

rem ---------- 1. �Ѿ������оͲ��ظ����� ----------
call :check_health
if not errorlevel 1 (
  echo   ��⵽ HOTPULSE �Ѿ������У����ڴ������...
  start "" "http://localhost:8787"
  timeout /t 2 >nul
  exit /b 0
)

rem ---------- 2. �״����а�װ���� ----------
if not exist "%ROOT%\node_modules" (
  echo   [1/3] �״����У����ڰ�װ������Լ 1-3 ���ӣ�...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   [����] ������װʧ�ܣ��������������˫�����ļ���
    pause
    exit /b 1
  )
)

rem ---------- 3. �������°汾 ----------
echo   [2/3] ���ڹ������°汾��Լ 10-20 �룬���Ժ�...
echo         ������־��д�룺������־.txt
call npm run build > "%LOG%" 2>&1
if errorlevel 1 (
  echo.
  echo   [����] ����ʧ�ܣ������Ǵ������飺
  echo   ----------------------------------------
  type "%LOG%"
  echo   ----------------------------------------
  echo   �������ı��������ҡ�
  pause
  exit /b 1
)

rem ---------- 4. ���´�����������ͬʱ����־д�� ������־.txt�� ----------
echo   [3/3] ������������...
echo         ������־��ʵʱ���浽��������־.txt
echo.
start "HOTPULSE SERVER" /D "%ROOT%" powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $Host.UI.RawUI.WindowTitle='HOTPULSE SERVER'; if ((Test-Path '������־.txt') -and ((Get-Item '������־.txt').Length -gt 5MB)) { Move-Item -Force '������־.txt' '������־.old.txt' }; ('===== ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' �������� =====') | Tee-Object -FilePath '������־.txt' -Append; npm start 2>&1 | Tee-Object -FilePath '������־.txt' -Append; Write-Host ''; Read-Host '������ֹͣ�����س��رմ���'"

rem ---------- 5. �ȶ˿ھ����������� ----------
set "READY="
for /l %%i in (1,1,30) do (
  if not defined READY (
    call :check_health
    if not errorlevel 1 set "READY=1"
    if not defined READY timeout /t 1 /nobreak >nul
  )
)

if defined READY (
  echo   �����ɹ���http://localhost:8787
  echo   ���������� "HOTPULSE SERVER" ������ر��Ǹ����ڼ���ֹͣ��
  echo   ��־ͬʱ�����ڣ�������־.txt
  start "" "http://localhost:8787"
  timeout /t 3 >nul
  exit /b 0
)

echo.
echo   [����] 30 ����û�м�⵽���������
echo   ��鿴 "HOTPULSE SERVER" ������ı�����Ϣ��
echo   Ҳ���Բ鿴��ĿĿ¼�µ� ������־.txt��
echo   ���û�� "HOTPULSE SERVER" ���ڣ�˵����������û��ִ�гɹ�����ѱ����ڽ�ͼ�����ҡ�
echo.
pause
exit /b 1

rem ---------- ��������ӳ��� ----------
:check_health
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:8787/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
exit /b %errorlevel%
