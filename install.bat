@echo off
setlocal
chcp 65001 >nul

rem Установка плагина в глобальный каталог OpenCode:
rem   %USERPROFILE%\.config\opencode\plugins\commandcode-cost\
rem Это каталог глобальных плагинов OpenCode V2 (и серверных, и TUI).
rem Если задан XDG_CONFIG_HOME, он используется вместо %USERPROFILE%\.config.
rem
rem Плагин добавляет в правую панель лимиты подписки CommandCode:
rem 5-часовое окно, неделю и кредиты текущего цикла. Ключ берётся из
rem подключения commandcode в OpenCode (fallback: переменная окружения
rem COMMAND_CODE_API_KEY или ~/.commandcode/auth.json).
rem Конфиги (cli.json, opencode.json) не меняются.

set "SRC=%~dp0plugin"
set "CONFIG_DIR=%USERPROFILE%\.config\opencode"
if not "%XDG_CONFIG_HOME%"=="" set "CONFIG_DIR=%XDG_CONFIG_HOME%\opencode"
set "DST=%CONFIG_DIR%\plugins\commandcode-cost"

if not exist "%SRC%\tui.tsx" (
  echo [ERROR] Не найден "%SRC%\tui.tsx". Запусти install.bat из корня репозитория.
  pause
  exit /b 1
)

if not exist "%DST%" mkdir "%DST%"

for %%F in (index.js api.js usage.js key.js rpc.js tui.tsx package.json) do (
  if exist "%SRC%\%%F" xcopy "%SRC%\%%F" "%DST%\" /Y >nul
)

echo [OK] Плагин установлен в: %DST%
echo.
echo Каталог plugins\^<имя^> подхватывается автоматически, править cli.json
echo и opencode.json не нужно.
echo.
echo После установки перезапусти сервис: opencode service restart
echo и заново открой OpenCode (TUI подхватывает плагин при запуске).
echo.
echo Проверка: в правой панели появится блок "Command Code" с процентами
echo 5-hour window и Weekly, а также кредитами текущего цикла.
echo Полные детали: слэш-команда /commandcode.
echo.

pause
