# 🔥 Rimbara

Sistem web full-stack untuk **identifikasi dan analisis tingkat keparahan kebakaran hutan dan lahan (Karhutla) di Indonesia** menggunakan metode **dNBR (Difference Normalized Burn Ratio)** dari citra **Sentinel-2 Level-2A** via **Google Earth Engine**.

- **Backend**: FastAPI + `earthengine-api` + SQLAlchemy (SQLite / siap PostgreSQL) + GeoPandas + ReportLab + Pillow
- **Frontend**: React (Vite) + `react-leaflet` + Recharts

---

## 1. Fitur Utama

- **Alur 3 Langkah Sederhana**: Pilih Lokasi (preset / gambar di peta / upload poligon GeoJSON & Shapefile `.zip`) → Pilih Waktu (pre-fire & post-fire) → **Hitung Analisis dNBR**.
- **Peta GIS Interaktif**: Basemap OpenStreetMap, Esri World Imagery, dan Google Satellite; layer switcher untuk RGB Pre-fire, RGB Post-fire, Heatmap dNBR, dan Klasifikasi Severity; slider opacity dan legenda.
- **Pemrosesan dNBR Otomatis (Google Earth Engine)**: Sentinel-2 Level-2A (`COPERNICUS/S2_SR_HARMONIZED`), cloud masking otomatis (SCL + QA60), komposit median, kalkulasi NBR & dNBR, klasifikasi keparahan standar USGS/KLHK, dan statistik luas dalam Hektar (skala 20 m).
- **Mode Demo (Simulasi)**: Dapat dijalankan tanpa koneksi GEE (tile PNG prosedural + statistik realistis sesuai luas ROI).
- **Database & Riwayat Analisis**: Setiap analisis otomatis tersimpan di SQLite (`backend/rimbara.db`), bisa dibuka ulang atau dihapus dari tab **🕒 Riwayat**.
- **Analytics & Ekspor**: Ringkasan KPI, Pie chart, Bar chart, tabel luas per kelas, serta ekspor **Laporan PDF**, **CSV**, dan **GeoJSON**.

---

## 2. Struktur Proyek

```
RIMBARA/
├── start.ps1                      # Skrip cepat jalankan backend + frontend (Windows)
├── README.md
├── .gitignore
├── backend/
│   ├── main.py                    # FastAPI app & seluruh endpoint /api/v1/*
│   ├── requirements.txt
│   ├── .env.example               # Template konfigurasi (salin ke .env)
│   ├── credentials/               # (gitignored) kunci JSON Service Account (opsional)
│   ├── core/
│   │   ├── config.py              # Settings (pydantic-settings)
│   │   └── severity.py            # Definisi 7 kelas keparahan dNBR (USGS/KLHK)
│   ├── db/
│   │   ├── database.py            # Koneksi SQLAlchemy (SQLite default / PostgreSQL)
│   │   └── models.py              # Model tabel analyses (riwayat analisis)
│   ├── models/
│   │   └── schemas.py             # Skema Pydantic request/response
│   └── services/
│       ├── gee_service.py         # Inisialisasi EE, cloud mask, NBR/dNBR, klasifikasi, getMapId
│       ├── demo_service.py        # Simulasi Mode Demo & tile PNG prosedural
│       ├── geo_utils.py           # GeoPandas: validasi ROI, upload GeoJSON/SHP, ekspor CSV/GeoJSON
│       └── pdf_service.py         # Generator Laporan PDF (ReportLab)
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js             # Proxy /api -> http://localhost:8000
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── index.css
        ├── api/rimbaraApi.js      # Klien API (health, analyze, upload ROI, history, export)
        ├── constants/severity.js  # Warna kelas, preset lokasi Karhutla Indonesia
        └── components/
            ├── RimbaraMap.jsx     # Peta utama, layer switcher, ROI drawer, tab Analisis/Riwayat
            ├── ControlPanel.jsx   # Panel 3 langkah (Lokasi, Waktu, Hitung) + Opsi Lanjutan
            ├── HistoryPanel.jsx   # Daftar riwayat analisis tersimpan
            ├── StatsPanel.jsx     # KPI, Pie chart, Bar chart, tabel, ekspor PDF/CSV/GeoJSON
            └── MapLegend.jsx      # Legenda severity & gradien dNBR
```

---

## 3. Metodologi & Klasifikasi Keparahan (USGS / KLHK)

- **Citra**: `COPERNICUS/S2_SR_HARMONIZED` (Sentinel-2 L2A)
- **Cloud Masking**: Band **SCL** (buang saturated, cloud shadow, air, awan medium/tinggi, cirrus, salju) + **QA60** bit 10 & 11
- **Rumus**:
  - `NBR = (B8 − B12) / (B8 + B12)`
  - `dNBR = NBR_pre − NBR_post`

| Kelas | Rentang dNBR | Keterangan |
|---|---|---|
| High Regrowth | `< -0.250` | Pertumbuhan kembali tinggi |
| Low Regrowth* | `-0.250 ≤ dNBR < -0.100` | Pertumbuhan kembali rendah |
| Unburned | `-0.100 ≤ dNBR < 0.100` | Tidak terbakar |
| Low Severity | `0.100 ≤ dNBR < 0.270` | Terbakar ringan |
| Moderate-Low Severity | `0.270 ≤ dNBR < 0.440` | Terbakar sedang-rendah |
| Moderate-High Severity | `0.440 ≤ dNBR < 0.660` | Terbakar sedang-tinggi |
| High Severity | `≥ 0.660` | Terbakar parah |

\* *Low Regrowth* disertakan sesuai tabel USGS agar tidak ada celah nilai. **Area terbakar** = akumulasi 4 kelas dengan `dNBR ≥ 0.100`.

---

## 4. Otentikasi Google Earth Engine

1. Buat / pilih **Google Cloud Project** di <https://console.cloud.google.com>, aktifkan **Google Earth Engine API**, dan daftarkan project di <https://code.earthengine.google.com/register>.
2. Salin `backend/.env.example` menjadi `backend/.env`, lalu isi `GEE_PROJECT=<project-id-kamu>` (huruf kecil).
3. Jalankan autentikasi sekali di terminal (pakai `--auth_mode=notebook` agar paling stabil di Windows):
   ```powershell
   cd backend
   .\.venv\Scripts\earthengine.exe authenticate --auth_mode=notebook
   ```
   Buka URL di browser → login → copy kode otorisasi → paste di terminal.

*(Untuk server/produksi, isi `GEE_SERVICE_ACCOUNT` dan `GEE_PRIVATE_KEY_PATH` di `backend/.env`.)*

---

## 5. Cara Menjalankan

### Cara Cepat (Windows)
```powershell
.\start.ps1
```

### Manual (2 Terminal)
**Backend (port 8000):**
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe main:app --reload --port 8000
```

**Frontend (port 5173):**
```powershell
cd frontend
npm.cmd run dev
```

Akses aplikasi:
- **Dashboard:** <http://localhost:5173>
- **Swagger API Docs:** <http://localhost:8000/docs>

---

## 6. Daftar Endpoint API

| Method | Endpoint | Fungsi |
|---|---|---|
| `GET` | `/api/v1/health` | Status API & koneksi Google Earth Engine |
| `GET` | `/api/v1/severity-classes` | Referensi 7 kelas keparahan dNBR |
| `POST` | `/api/v1/analyze-dnbr` | Analisis dNBR (live GEE atau `demo_mode: true`) & simpan ke DB |
| `POST` | `/api/v1/roi/upload` | Unggah poligon ROI (`.geojson`, `.json`, atau `.zip` Shapefile) |
| `GET` | `/api/v1/analyses` | Daftar riwayat analisis tersimpan |
| `GET` | `/api/v1/analyses/{id}` | Muat ulang detail analisis tersimpan |
| `DELETE` | `/api/v1/analyses/{id}` | Hapus satu riwayat analisis |
| `POST` | `/api/v1/export?fmt=pdf\|csv\|geojson` | Ekspor laporan PDF, tabel CSV, atau poligon GeoJSON |
| `GET` | `/api/v1/demo-tiles/{layer}/{z}/{x}/{y}.png` | Tile PNG prosedural untuk Mode Demo |
