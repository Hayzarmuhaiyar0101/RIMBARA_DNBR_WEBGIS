# Jalankan Backend FastAPI + Frontend Vite Rimbara sekaligus
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Menjalankan Rimbara Backend (http://localhost:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend'; .\.venv\Scripts\uvicorn.exe main:app --reload --port 8000"

Write-Host "Menjalankan Rimbara Frontend (http://localhost:5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\frontend'; npm.cmd run dev"

Write-Host "Selesai! Buka http://localhost:5173 di browser." -ForegroundColor Yellow
