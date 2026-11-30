@echo off
set PORT=47321

powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; if (-not $c) { Write-Host 'Kaladont is not running.'; exit }; $c | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force }; Write-Host 'Kaladont server stopped.'"

rem Keep the message on screen for a moment before the window closes.
ping -n 3 127.0.0.1 >nul
