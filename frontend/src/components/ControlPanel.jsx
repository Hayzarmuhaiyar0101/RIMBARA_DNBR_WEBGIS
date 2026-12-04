import { useRef, useState } from 'react';
import { searchLocation } from '../api/rimbaraApi.js';
import { FIRE_PRESETS, formatHa } from '../constants/severity.js';
import { IconBoxDraw, IconCrosshair, IconSearch, IconSpark, IconUpload } from './Icons.jsx';

const QUICK_YEARS = [
  { label: '2019', preS: '2019-06-01', preE: '2019-07-31', postS: '2019-10-15', postE: '2019-11-30' },
  { label: '2023 (El Niño)', preS: '2023-05-01', preE: '2023-06-30', postS: '2023-10-15', postE: '2023-11-30' },
  { label: '2024', preS: '2024-05-01', preE: '2024-06-30', postS: '2024-10-01', postE: '2024-11-30' },
  { label: '2025', preS: '2025-05-01', preE: '2025-06-30', postS: '2025-10-01', postE: '2025-11-30' },
  { label: '2026', preS: '2026-05-01', preE: '2026-06-30', postS: '2026-10-01', postE: '2026-11-30' },
];

export default function ControlPanel({
  form,
  setForm,
  customRoi,
  onUploadRoi,
  onClearCustomRoi,
  uploadingRoi,
  drawMode,
  onToggleDraw,
  onZoomRoi,
  onSubmit,
  loading,
  roiValid,
  estimatedHa,
  locationError,
  analysisError,
  loadingMessage,
}) {
  const fileInputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchMsg, setSearchMsg] = useState(null);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const overLimit = estimatedHa > 500_000;

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setSearchMsg(null);
    try {
      const items = await searchLocation(q);
      setSearchResults(items);
      if (items.length === 0) setSearchMsg('Lokasi tidak ditemukan di Indonesia.');
    } catch (err) {
      setSearchMsg(err.message);
    } finally {
      setSearching(false);
    }
  };

  const pickLocation = (loc) => {
    onClearCustomRoi();
    setForm((f) => ({
      ...f,
      name: loc.short_name,
      min_lat: String(loc.min_lat),
      min_lon: String(loc.min_lon),
      max_lat: String(loc.max_lat),
      max_lon: String(loc.max_lon),
    }));
    setSearchResults([]);
    setSearchMsg(null);
    setQuery(loc.short_name);
    setTimeout(onZoomRoi, 50);
  };

  const handlePreset = (e) => {
    const preset = FIRE_PRESETS.find((p) => p.id === e.target.value);
    if (!preset) return;
    onClearCustomRoi();
    setSearchResults([]);
    setForm((f) => ({
      ...f,
      name: preset.name,
      min_lat: preset.min_lat,
      min_lon: preset.min_lon,
      max_lat: preset.max_lat,
      max_lon: preset.max_lon,
      pre_fire_start: preset.pre_fire_start,
      pre_fire_end: preset.pre_fire_end,
      post_fire_start: preset.post_fire_start,
      post_fire_end: preset.post_fire_end,
    }));
    setTimeout(onZoomRoi, 50);
  };

  const applyQuickYear = (y) => {
    setForm((f) => ({
      ...f,
      pre_fire_start: y.preS,
      pre_fire_end: y.preE,
      post_fire_start: y.postS,
      post_fire_end: y.postE,
    }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) onUploadRoi(file);
    e.target.value = '';
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <form className="card analysis-form" onSubmit={handleSubmit}>
      {/* 1. LOKASI */}
      <div className="step-group">
        <div className="section-head">
          <div className="step-title">
            <h2>Lokasi</h2>
          </div>
          {roiValid && (
            <span className={`area-pill ${overLimit ? 'area-pill-warn' : ''}`} title="Estimasi luas ROI saat ini">
              ~{formatHa(customRoi ? customRoi.area_ha : Math.round(estimatedHa))}
            </span>
          )}
        </div>

        <div className="search-row">
          <div className="search-wrap">
            <IconSearch size={14} className="search-icon" />
            <input
              type="text"
              className="search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Cari kota, gunung, taman nasional…"
            />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleSearch}
            disabled={searching || query.trim().length < 2}
          >
            {searching ? '…' : 'Cari'}
          </button>
        </div>

        {searchMsg && <p className="hint" role="status">{searchMsg}</p>}

        {searchResults.length > 0 && (
          <ul className="search-results">
            {searchResults.map((loc, idx) => (
              <li key={`${loc.lat}-${loc.lon}-${idx}`}>
                <button type="button" onClick={() => pickLocation(loc)}>
                  <b>{loc.short_name}</b>
                  <span>{loc.display_name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <select className="select" defaultValue="" onChange={handlePreset} aria-label="Contoh kejadian Karhutla">
          <option value="" disabled>
            Atau pilih contoh kejadian Karhutla…
          </option>
          {FIRE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <div className="btn-row">
          <button type="button" className={`btn btn-sm icon-inline ${drawMode ? 'btn-warning' : ''}`} onClick={onToggleDraw}>
            <IconBoxDraw size={13} /> {drawMode ? 'Batal' : 'Gambar ROI'}
          </button>
          <button
            type="button"
            className="btn btn-sm icon-inline"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingRoi}
            title="Unggah file .geojson, .json, atau .zip (Shapefile)"
          >
            <IconUpload size={13} /> {uploadingRoi ? 'Mengunggah…' : 'Upload ROI'}
          </button>
          <button type="button" className="btn btn-sm icon-inline" onClick={onZoomRoi} disabled={!roiValid}>
            <IconCrosshair size={13} /> Fokus
          </button>
          <input ref={fileInputRef} type="file" accept=".geojson,.json,.zip" hidden onChange={handleFileChange} />
        </div>

        {locationError && <p className="alert alert-error" role="alert">{locationError}</p>}
        {!roiValid && <p className="hint hint-error">Periksa koordinat ROI di Opsi Lanjutan.</p>}
        {overLimit && (
          <p className="hint hint-error">Luas kotak melebihi batas 500.000 ha. Perkecil ROI agar tidak timeout.</p>
        )}

        {customRoi && (
          <div className="roi-chip">
            <span>
              Poligon: <b>{customRoi.name}</b> ({formatHa(customRoi.area_ha)})
            </span>
            <button type="button" className="icon-btn" onClick={onClearCustomRoi} title="Hapus poligon">
              ✖
            </button>
          </div>
        )}
      </div>

      {/* 2. WAKTU */}
      <div className="step-group">
        <div className="step-title">
          <h2>Periode</h2>
        </div>

        <div className="year-chips" title="Isi cepat periode kemarau per tahun">
          {QUICK_YEARS.map((y) => {
            const active = form.pre_fire_start === y.preS && form.post_fire_end === y.postE;
            return (
              <button
                key={y.label}
                type="button"
                className={`chip ${active ? 'chip-active' : ''}`}
                onClick={() => applyQuickYear(y)}
              >
                {y.label}
              </button>
            );
          })}
        </div>

        <div className="date-block">
          <span className="date-label">Sebelum kebakaran (Pre-fire)</span>
          <div className="date-range">
            <input type="date" value={form.pre_fire_start} onChange={update('pre_fire_start')} required aria-label="Pre-fire mulai" />
            <span className="date-sep">s/d</span>
            <input type="date" value={form.pre_fire_end} onChange={update('pre_fire_end')} required aria-label="Pre-fire selesai" />
          </div>
        </div>
        <div className="date-block">
          <span className="date-label">Sesudah kebakaran (Post-fire)</span>
          <div className="date-range">
            <input type="date" value={form.post_fire_start} onChange={update('post_fire_start')} required aria-label="Post-fire mulai" />
            <span className="date-sep">s/d</span>
            <input type="date" value={form.post_fire_end} onChange={update('post_fire_end')} required aria-label="Post-fire selesai" />
          </div>
        </div>
      </div>

      {/* OPSI LANJUTAN */}
      <details className="advanced">
        <summary>Opsi Lanjutan</summary>
        <div className="advanced-body">
          <label className="field">
            <span>Label Analisis</span>
            <input type="text" value={form.name} onChange={update('name')} placeholder="Nama lokasi" maxLength={200} />
          </label>

          <div className="grid-2">
            <label className="field">
              <span>Min Lat</span>
              <input type="number" step="any" value={form.min_lat} onChange={update('min_lat')} disabled={Boolean(customRoi)} required />
            </label>
            <label className="field">
              <span>Max Lat</span>
              <input type="number" step="any" value={form.max_lat} onChange={update('max_lat')} disabled={Boolean(customRoi)} required />
            </label>
            <label className="field">
              <span>Min Lon</span>
              <input type="number" step="any" value={form.min_lon} onChange={update('min_lon')} disabled={Boolean(customRoi)} required />
            </label>
            <label className="field">
              <span>Max Lon</span>
              <input type="number" step="any" value={form.max_lon} onChange={update('max_lon')} disabled={Boolean(customRoi)} required />
            </label>
          </div>
          {!roiValid && <p className="hint hint-error">Pastikan min &lt; max untuk lat & lon.</p>}

          <label className="field">
            <span>Maks. awan: {form.max_cloud_percentage}%</span>
            <input type="range" min="5" max="100" step="5" value={form.max_cloud_percentage} onChange={update('max_cloud_percentage')} />
          </label>

          <label className="toggle-row">
            <input
              type="checkbox"
              checked={form.demo_mode}
              onChange={(e) => setForm((f) => ({ ...f, demo_mode: e.target.checked }))}
            />
            <span>Mode Demo (simulasi tanpa GEE)</span>
          </label>
        </div>
      </details>
      <button type="submit" className="btn btn-primary btn-block icon-inline-center" disabled={loading || uploadingRoi || !roiValid || overLimit}>
        {loading ? <span className="spinner spinner-inline" aria-hidden="true" /> : <IconSpark size={16} />}
        {loading ? 'Memproses analisis…' : 'Hitung Analisis dNBR'}
      </button>
      {loading && <p className="hint" role="status">{loadingMessage}</p>}
      {analysisError && <p className="alert alert-error" role="alert">{analysisError}</p>}
    </form>
  );
}
