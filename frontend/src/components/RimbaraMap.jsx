/**
 * MAIN FRONTEND DASHBOARD — RIMBARA (React + Leaflet)
 * Menghubungkan form input lokasi/waktu, API analisis dNBR, dan tampilan peta interaktif.
 * Utilitas peta (RoiDrawer, SwipeCompareLayers, FitBounds) dipisahkan di `MapHelpers.jsx`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker,
  GeoJSON,
  MapContainer,
  Pane,
  Popup,
  Rectangle,
  ScaleControl,
  TileLayer,
  Tooltip as LeafletTooltip,
} from 'react-leaflet';

import {
  analyzeDnbr,
  deleteAnalysis,
  exportResult,
  getAnalysis,
  getHealth,
  listAnalyses,
  uploadRoiFile,
} from '../api/rimbaraApi.js';
import { DEFAULT_FORM, FIRE_PRESETS, INDONESIA_BOUNDS, INDONESIA_CENTER, formatHa } from '../constants/severity.js';
import ControlPanel from './ControlPanel.jsx';
import HistoryPanel from './HistoryPanel.jsx';
import ImageComparison from './ImageComparison.jsx';
import {
  IconBoxDraw,
  IconColumns,
  IconCrosshair,
  IconFlame,
  IconGlobe,
  IconHistory,
  IconMap,
} from './Icons.jsx';
import {
  ANALYSIS_LAYERS,
  BASEMAPS,
  EscapeHandler,
  FitBounds,
  GEE_ATTRIBUTION,
  InvalidateMapSize,
  MapPointerEvents,
  MapZoomBridge,
  RoiDrawer,
  SwipeCompareLayers,
  SwipeDivider,
  approxBoundsAreaHa,
  formToBounds,
  presetCenter,
} from './MapHelpers.jsx';
import MapLegend from './MapLegend.jsx';
import StatsPanel from './StatsPanel.jsx';

const LOADING_STEPS = [
  'Mengambil koleksi citra Sentinel-2 L2A…',
  'Membersihkan awan & bayangan (SCL + QA60)…',
  'Menghitung komposit median, NBR & dNBR…',
  'Klasifikasi 7 kelas & statistik luasan…',
];

export default function RimbaraMap() {
  const [tab, setTab] = useState('analyze');
  const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia('(max-width: 760px)').matches);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [customRoi, setCustomRoi] = useState(null);
  const [uploadingRoi, setUploadingRoi] = useState(false);
  const [connection, setConnection] = useState('checking');

  const [drawMode, setDrawMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [loadingMode, setLoadingMode] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [result, setResult] = useState(null);

  const [basemapId, setBasemapId] = useState('hybrid');
  const [activeLayer, setActiveLayer] = useState('severity');
  const [compareMode, setCompareMode] = useState(false);
  const [imageComparisonOpen, setImageComparisonOpen] = useState(false);
  const [compareRightLayer, setCompareRightLayer] = useState('severity');
  const [splitPct, setSplitPct] = useState(50);
  const [opacity, setOpacity] = useState(0.85);
  const [selectedClassKey, setSelectedClassKey] = useState(null);

  const [clickedPoint, setClickedPoint] = useState(null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [cursorCoords, setCursorCoords] = useState(null);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const resultPanelRef = useRef(null);
  const loadingMessage = loadingMode === 'history' ? 'Memuat hasil riwayat…'
    : loadingMode === 'demo' ? 'Menjalankan simulasi dNBR…' : LOADING_STEPS[loadingStep];

  useEffect(() => {
    resultPanelRef.current?.scrollIntoView({ block: 'start' });
  }, [result]);

  const abortRef = useRef(null);
  const zoomRef = useRef(null);
  const toastTimerRef = useRef(null);

  const roiBounds = useMemo(() => formToBounds(form), [form]);
  const estimatedHa = useMemo(() => approxBoundsAreaHa(roiBounds), [roiBounds]);
  const currentBasemap = useMemo(() => BASEMAPS.find((b) => b.id === basemapId) ?? BASEMAPS[0], [basemapId]);

  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshHistory = useCallback(async () => {
    setLoadingHistory(true);
    setError((current) => current?.section === 'history' ? null : current);
    try {
      setHistory(await listAnalyses());
    } catch (err) {
      setError((current) => current ?? { section: 'history', message: `Gagal memuat riwayat: ${err.message}` });
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    getHealth()
      .then((h) => {
        const ready = Boolean(h.earth_engine?.initialized);
        setConnection(ready ? 'live' : 'demo');
        if (!ready) setForm((f) => ({ ...f, demo_mode: true }));
      })
      .catch(() => setConnection('offline'));
    refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    if (!loading) {
      setLoadingStep(0);
      return undefined;
    }
    const id = setInterval(() => {
      setLoadingStep((s) => (s < LOADING_STEPS.length - 1 ? s + 1 : s));
    }, 1700);
    return () => clearInterval(id);
  }, [loading]);

  // --- Aksi utama: kirim permintaan analisis dNBR ke FastAPI ---
  const runAnalysisWith = useCallback(
    async (targetForm, targetCustomRoi = customRoi) => {
      const bounds = formToBounds(targetForm);
      if (!bounds) return setError({ section: 'location', message: 'Koordinat ROI tidak valid.' });

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const payload = {
        name: targetForm.name?.trim() || null,
        demo_mode: Boolean(targetForm.demo_mode),
        min_lat: parseFloat(targetForm.min_lat),
        min_lon: parseFloat(targetForm.min_lon),
        max_lat: parseFloat(targetForm.max_lat),
        max_lon: parseFloat(targetForm.max_lon),
        pre_fire_start: targetForm.pre_fire_start,
        pre_fire_end: targetForm.pre_fire_end,
        post_fire_start: targetForm.post_fire_start,
        post_fire_end: targetForm.post_fire_end,
        max_cloud_percentage:
          targetForm.max_cloud_percentage === '' ? null : parseFloat(targetForm.max_cloud_percentage),
        roi_geojson: targetCustomRoi ? targetCustomRoi.geojson : null,
      };

      setLoadingMode(payload.demo_mode ? 'demo' : 'live');
      setLoading(true);
      setError(null);
      setSelectedClassKey(null);
      setClickedPoint(null);
      try {
        const data = await analyzeDnbr(payload, controller.signal);
        setResult(data);
        setActiveLayer('severity');
        setCompareRightLayer('severity');
        setFitTrigger((t) => t + 1);
        refreshHistory();
        showToast(`Analisis selesai · ${formatHa(data.statistics.burned_area_ha)} terindikasi terbakar`);
      } catch (err) {
        if (err.name !== 'AbortError') setError({ section: 'analysis', message: err.message });
      } finally {
        if (abortRef.current === controller) setLoading(false);
      }
    },
    [customRoi, refreshHistory, showToast],
  );

  const handleAnalyze = useCallback(() => runAnalysisWith(form, customRoi), [form, customRoi, runAnalysisWith]);

  const selectPresetFromMap = useCallback(
    (p, autoRun = false) => {
      const nextForm = {
        ...form,
        name: p.name,
        min_lat: p.min_lat,
        min_lon: p.min_lon,
        max_lat: p.max_lat,
        max_lon: p.max_lon,
        pre_fire_start: p.pre_fire_start,
        pre_fire_end: p.pre_fire_end,
        post_fire_start: p.post_fire_start,
        post_fire_end: p.post_fire_end,
      };
      setCustomRoi(null);
      setClickedPoint(null);
      setForm(nextForm);
      setFitTrigger((t) => t + 1);
      if (autoRun) runAnalysisWith(nextForm, null);
    },
    [form, runAnalysisWith],
  );

  const createRoiFromPoint = useCallback(
    (pt, autoRun = false) => {
      const delta = 0.12; // ~26 x 26 km
      const nextForm = {
        ...form,
        name: `Titik (${pt.lat.toFixed(2)}, ${pt.lng.toFixed(2)})`,
        min_lat: (pt.lat - delta).toFixed(5),
        min_lon: (pt.lng - delta).toFixed(5),
        max_lat: (pt.lat + delta).toFixed(5),
        max_lon: (pt.lng + delta).toFixed(5),
      };
      setCustomRoi(null);
      setClickedPoint(null);
      setForm(nextForm);
      setFitTrigger((t) => t + 1);
      showToast('ROI baru dipasang dari titik klik peta');
      if (autoRun) runAnalysisWith(nextForm, null);
    },
    [form, runAnalysisWith, showToast],
  );

  const handleRoiDrawn = useCallback(
    (b) => {
      setCustomRoi(null);
      setClickedPoint(null);
      setForm((f) => ({
        ...f,
        name: `Area Kustom (${b.getSouth().toFixed(2)}, ${b.getWest().toFixed(2)})`,
        min_lat: b.getSouth().toFixed(5),
        min_lon: b.getWest().toFixed(5),
        max_lat: b.getNorth().toFixed(5),
        max_lon: b.getEast().toFixed(5),
      }));
      setDrawMode(false);
      showToast('Kotak ROI selesai digambar');
    },
    [showToast],
  );

  const handleUploadRoi = useCallback(
    async (file) => {
      setUploadingRoi(true);
      setError(null);
      try {
        const uploaded = await uploadRoiFile(file);
        setCustomRoi(uploaded);
        setClickedPoint(null);
        setForm((f) => ({
          ...f,
          name: uploaded.name || f.name,
          min_lat: String(uploaded.min_lat),
          min_lon: String(uploaded.min_lon),
          max_lat: String(uploaded.max_lat),
          max_lon: String(uploaded.max_lon),
        }));
        setFitTrigger((t) => t + 1);
        showToast(`Poligon "${uploaded.name}" dimuat (${formatHa(uploaded.area_ha)})`);
      } catch (err) {
        setError({ section: 'location', message: `Unggah ROI gagal: ${err.message}` });
      } finally {
        setUploadingRoi(false);
      }
    },
    [showToast],
  );

  const handleSelectHistory = useCallback(
    async (id) => {
      setLoadingMode('history');
      setLoading(true);
      setError(null);
      setSelectedClassKey(null);
      try {
        const data = await getAnalysis(id);
        const r = data.request;
        setForm({
          name: data.name ?? '',
          min_lat: String(r.min_lat),
          min_lon: String(r.min_lon),
          max_lat: String(r.max_lat),
          max_lon: String(r.max_lon),
          pre_fire_start: r.pre_fire_start,
          pre_fire_end: r.pre_fire_end,
          post_fire_start: r.post_fire_start,
          post_fire_end: r.post_fire_end,
          max_cloud_percentage: r.max_cloud_percentage != null ? String(r.max_cloud_percentage) : '60',
          demo_mode: Boolean(data.is_demo),
        });
        setCustomRoi(
          r.roi_geojson ? { name: data.name ?? 'Poligon tersimpan', area_ha: data.statistics.roi_area_ha, geojson: r.roi_geojson } : null,
        );
        setResult(data);
        setActiveLayer('severity');
        setTab('analyze');
        setFitTrigger((t) => t + 1);
        showToast(`Riwayat "${data.name}" dimuat`);
      } catch (err) {
        setError({ section: 'history', message: `Gagal memuat riwayat: ${err.message}` });
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  const handleDeleteHistory = useCallback(
    async (id) => {
      try {
        await deleteAnalysis(id);
        setHistory((prev) => prev.filter((item) => item.id !== id));
        if (result?.analysis_id === id) {
          setResult(null);
          setCompareMode(false);
        }
        showToast('Riwayat dihapus');
      } catch (err) {
        setError({ section: 'history', message: `Gagal menghapus riwayat: ${err.message}` });
      }
    },
    [result, showToast],
  );

  const handleExport = useCallback(
    async (fmt) => {
      if (!result) return;
      try {
        await exportResult(result, fmt);
        showToast(`Ekspor ${fmt.toUpperCase()} berhasil diunduh`);
      } catch (err) {
        setError({ section: 'result', message: `Ekspor gagal: ${err.message}` });
      }
    },
    [result, showToast],
  );

  const canCompareImages = Boolean(result?.layers?.rgb_pre && result?.layers?.rgb_post);

  return (
    <div className="app">
      {/* SIDEBAR KIRI */}
      <aside className="sidebar" id="dashboard-panel" hidden={!sidebarOpen} aria-label="Panel RIMBARA">
        <header className="brand">
          <div className="brand-logo">
            <IconFlame size={22} />
          </div>
          <div style={{ flex: 1 }}>
            <h1>RIMBARA</h1>
            <p>Analisis Karhutla · dNBR Sentinel-2</p>
          </div>
          <span className={connection === 'live' ? 'gee-pill gee-pill-ok' : 'gee-pill'} role="status">
            <span className="status-dot" />
            {{ live: 'Live GEE', demo: 'Demo tersedia', offline: 'API offline', checking: 'Memeriksa API' }[connection]}
          </span>
        </header>

        <nav className="tabs" aria-label="Panel dashboard">
          <button
            type="button"
            className={`tab icon-inline-center ${tab === 'analyze' ? 'tab-active' : ''}`}
            aria-pressed={tab === 'analyze'}
            onClick={() => setTab('analyze')}
          >
            <IconMap size={14} /> Analisis
          </button>
          <button
            type="button"
            className={`tab icon-inline-center ${tab === 'history' ? 'tab-active' : ''}`}
            aria-pressed={tab === 'history'}
            onClick={() => setTab('history')}
          >
            <IconHistory size={14} /> Riwayat ({history.length})
          </button>
        </nav>

        {tab === 'history' && error?.section === 'history' && <p className="alert alert-error" role="alert">{error.message}</p>}

        {tab === 'history' ? (
          <HistoryPanel
            items={history}
            activeId={result?.analysis_id}
            loading={loadingHistory}
            onSelect={handleSelectHistory}
            onDelete={handleDeleteHistory}
            onRefresh={refreshHistory}
          />
        ) : (
          <>
            <ControlPanel
              form={form}
              setForm={setForm}
              customRoi={customRoi}
              onUploadRoi={handleUploadRoi}
              onClearCustomRoi={() => setCustomRoi(null)}
              uploadingRoi={uploadingRoi}
              drawMode={drawMode}
              onToggleDraw={() => {
                if (!drawMode && window.matchMedia('(max-width: 760px)').matches) setSidebarOpen(false);
                setDrawMode((d) => !d);
              }}
              onZoomRoi={() => setFitTrigger((t) => t + 1)}
              onSubmit={handleAnalyze}
              loading={loading}
              roiValid={Boolean(roiBounds)}
              estimatedHa={estimatedHa}
              locationError={error?.section === 'location' ? error.message : null}
              analysisError={error?.section === 'analysis' ? error.message : null}
              loadingMessage={loadingMessage}
            />

            {result && (
              <StatsPanel
                result={result}
                selectedKey={selectedClassKey}
                onSelectKey={setSelectedClassKey}
                onExport={handleExport}
                onCompareImages={canCompareImages ? () => setImageComparisonOpen(true) : undefined}
                panelRef={resultPanelRef}
                error={error?.section === 'result' ? error.message : null}
              />
            )}
          </>
        )}
      </aside>

      {/* PETA KANAN */}
      <main className="map-wrapper">
        <button
          type="button"
          className="sidebar-toggle"
          onClick={() => setSidebarOpen((o) => !o)}
          aria-expanded={sidebarOpen}
          aria-controls="dashboard-panel"
        >
          <IconColumns size={16} /> {sidebarOpen ? 'Lipat panel' : 'Buka panel'}
        </button>

        {!drawMode && (
          <div className="map-hud">
            <div className="hud-title">{result?.name || form.name || 'ROI Kustom'}</div>
            <div className="hud-sub">{result?.request?.pre_fire_start ?? form.pre_fire_start} → {result?.request?.post_fire_end ?? form.post_fire_end}</div>
          </div>
        )}

        {/* Toast Notifikasi */}
        {toast && <div className="map-toast" role="status">✓ {toast}</div>}

        {/* Toolbar Kustom Kiri Atas Peta */}
        <div className="map-toolbar">
          <div className="zoom-group">
            <button type="button" className="tool-icon" onClick={() => zoomRef.current?.zoomIn()} title="Perbesar (+)">
              +
            </button>
            <button type="button" className="tool-icon" onClick={() => zoomRef.current?.zoomOut()} title="Perkecil (-)">
              −
            </button>
            <button
              type="button"
              className="tool-icon"
              onClick={() => zoomRef.current?.resetIndonesia()}
              title="Reset tampilan seluruh Indonesia"
            >
              <IconGlobe size={14} />
            </button>
          </div>
          <button
            type="button"
            className={`tool-btn icon-inline ${drawMode ? 'tool-btn-active' : ''}`}
            onClick={() => setDrawMode((d) => !d)}
            aria-pressed={drawMode}
            title="Gambar kotak area analisis (ROI) langsung di peta"
          >
            <IconBoxDraw size={14} /> {drawMode ? 'Batal' : 'Gambar ROI'}
          </button>
          <button
            type="button"
            className="tool-btn icon-inline"
            onClick={() => setFitTrigger((t) => t + 1)}
            disabled={!roiBounds}
            title="Zoom peta ke area ROI aktif"
          >
            <IconCrosshair size={14} /> Fokus ROI
          </button>
        </div>

        <details className="map-dock">
          <summary>Peta & layer</summary>
          <div className="dock-content">
            <label className="field">
              <span>Basemap</span>
              <select className="select" value={basemapId} onChange={(e) => setBasemapId(e.target.value)}>
                {BASEMAPS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            {result && (
              <div className="dock-analysis">
                {canCompareImages && (
                  <button type="button" className="btn icon-inline" aria-haspopup="dialog" onClick={() => setImageComparisonOpen(true)}>
                    <IconColumns size={14} /> Bandingkan Citra
                  </button>
                )}
                <label className="field">
                  <span>{compareMode ? 'Layer kanan (kiri RGB Pre)' : 'Layer analisis'}</span>
                  <select
                    className="select"
                    value={compareMode ? compareRightLayer : activeLayer}
                    onChange={(e) => (compareMode ? setCompareRightLayer : setActiveLayer)(e.target.value)}
                  >
                    {ANALYSIS_LAYERS.filter((layer) => !compareMode || layer.key !== 'rgb_pre').map((layer) => (
                      <option key={layer.key} value={layer.key}>{layer.short}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Opasitas {Math.round(opacity * 100)}%</span>
                  <input type="range" min="0" max="1" step="0.05" value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
                </label>
                <button type="button" className="btn icon-inline" aria-pressed={compareMode} onClick={() => setCompareMode((m) => !m)}>
                  <IconColumns size={14} /> {compareMode ? 'Tutup Swipe' : 'Bandingkan dengan Swipe'}
                </button>
              </div>
            )}
          </div>
        </details>

        {/* Garis pembatas interaktif mode Swipe */}
        {result && compareMode && (
          <>
            <SwipeDivider splitPct={splitPct} onChange={setSplitPct} />
            <div className="swipe-label swipe-label-left">Sebelum (RGB Pre-fire)</div>
            <div className="swipe-label swipe-label-right">
              Sesudah ({ANALYSIS_LAYERS.find((x) => x.key === compareRightLayer)?.short})
            </div>
          </>
        )}

        {drawMode && <div className="map-banner">Klik dan geser pada peta untuk menggambar ROI · Esc untuk batal</div>}

        {loading && (
          <div className="map-loading">
            <div className="loading-card" role="status">
              <div className="spinner" />
              <div className="loading-title">
                {loadingMode === 'live' ? 'Memproses Citra Sentinel-2 (GEE)…' : loadingMessage}
              </div>
              {loadingMode === 'live' && <ul className="loading-steps">
                {LOADING_STEPS.map((txt, i) => (
                  <li key={txt} className={i <= loadingStep ? 'step-on' : ''}>
                    {i < loadingStep ? '✓' : i === loadingStep ? '◌' : '·'} {txt}
                  </li>
                ))}
              </ul>}
            </div>
          </div>
        )}

        <MapContainer
          center={INDONESIA_CENTER}
          zoom={5}
          minZoom={4}
          zoomControl={false}
          maxBounds={[
            [INDONESIA_BOUNDS[0][0] - 10, INDONESIA_BOUNDS[0][1] - 15],
            [INDONESIA_BOUNDS[1][0] + 10, INDONESIA_BOUNDS[1][1] + 15],
          ]}
          className="map"
          boxZoom={false}
        >
          <EscapeHandler active={drawMode} onCancel={() => setDrawMode(false)} />
          <InvalidateMapSize dep={sidebarOpen} />
          <MapZoomBridge zoomRef={zoomRef} />
          <MapPointerEvents drawMode={drawMode} onHover={setCursorCoords} onMapClick={setClickedPoint} />

          {/* Basemap aktif */}
          <TileLayer
            key={currentBasemap.id}
            url={currentBasemap.url}
            attribution={currentBasemap.attribution}
            subdomains={currentBasemap.subdomains ?? 'abc'}
            maxZoom={19}
          />

          {/* Layer analisis tunggal ATAU mode Swipe */}
          {result && !compareMode && (
            <TileLayer
              key={`${activeLayer}-${result.generated_at}`}
              url={result.layers[activeLayer]}
              opacity={opacity}
              attribution={result.is_demo ? 'Simulasi dNBR (Mode Demo) · Rimbara' : GEE_ATTRIBUTION}
              zIndex={400}
              maxZoom={19}
            />
          )}
          {result && compareMode && (
            <SwipeCompareLayers
              leftUrl={result.layers.rgb_pre}
              rightUrl={result.layers[compareRightLayer]}
              splitPct={splitPct}
              opacity={opacity}
              attribution={result.is_demo ? 'Simulasi dNBR (Mode Demo) · Rimbara' : GEE_ATTRIBUTION}
              layerKey={`${compareRightLayer}-${result.generated_at}`}
            />
          )}

          {/* Pin Preset Karhutla Indonesia */}
          {FIRE_PRESETS.map((p) => {
            const selected = form.min_lat === p.min_lat && form.min_lon === p.min_lon;
            return (
              <CircleMarker
                key={p.id}
                center={presetCenter(p)}
                radius={selected ? 9 : 6}
                pathOptions={{ color: '#fff', weight: 2, fillColor: selected ? 'var(--primary)' : 'var(--primary-hover)', fillOpacity: 0.92 }}
              >
                <LeafletTooltip direction="top" offset={[0, -6]}>
                  <b>{p.label}</b>
                </LeafletTooltip>
                <Popup>
                  <div className="map-popup">
                    <strong>{p.name}</strong>
                    <div>Pre: {p.pre_fire_start} s/d {p.pre_fire_end}</div>
                    <div>Post: {p.post_fire_start} s/d {p.post_fire_end}</div>
                    <div className="popup-actions">
                      <button type="button" className="popup-btn popup-btn-ghost" onClick={() => selectPresetFromMap(p, false)}>
                        Fokus
                      </button>
                      <button type="button" className="popup-btn" onClick={() => selectPresetFromMap(p, true)}>
                        Hitung Langsung
                      </button>
                    </div>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}

          {/* Pin Klik Bebas di Peta untuk buat ROI instan */}
          {clickedPoint && (
            <CircleMarker
              center={[clickedPoint.lat, clickedPoint.lng]}
              radius={7}
              pathOptions={{ color: '#fff', weight: 2, fillColor: 'var(--primary)', fillOpacity: 0.95 }}
            >
              <Popup eventHandlers={{ remove: () => setClickedPoint(null) }}>
                <div className="map-popup">
                  <strong>Titik Peta Dipilih</strong>
                  <div>
                    Lat {clickedPoint.lat.toFixed(4)}, Lon {clickedPoint.lng.toFixed(4)}
                  </div>
                  <div className="popup-actions">
                    <button
                      type="button"
                      className="popup-btn popup-btn-ghost"
                      onClick={() => createRoiFromPoint(clickedPoint, false)}
                    >
                      Pasang ROI
                    </button>
                    <button type="button" className="popup-btn" onClick={() => createRoiFromPoint(clickedPoint, true)}>
                      Pasang & Hitung
                    </button>
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          )}

          <Pane name="roi-outline" style={{ zIndex: 450, pointerEvents: 'none' }}>
            {customRoi?.geojson ? (
              <GeoJSON
                key={`${customRoi.name}-${form.min_lat}-${form.min_lon}`}
                data={customRoi.geojson}
                style={{ color: 'var(--roi-line)', className: 'roi-outline', weight: 3, fillColor: 'var(--roi-line)', fillOpacity: result ? 0.03 : 0.14 }}
                interactive={false}
              />
            ) : (
              roiBounds && (
                <Rectangle
                  bounds={roiBounds}
                  pathOptions={{
                    color: 'var(--roi-line)',
                    className: 'roi-outline',
                    weight: 3,
                    fillColor: 'var(--roi-line)',
                    fillOpacity: result ? 0.02 : 0.12,
                    dashArray: result ? null : '6 4',
                  }}
                  interactive={false}
                />
              )
            )}
  
            <RoiDrawer active={drawMode} onComplete={handleRoiDrawn} />
          </Pane>
          <FitBounds bounds={roiBounds} trigger={fitTrigger} />
          <ScaleControl position="bottomleft" imperial={false} />
        </MapContainer>

        {/* Koordinat Kursor Live */}
        <div className="coord-bar">
          {cursorCoords
            ? `Lat ${cursorCoords.lat.toFixed(4)}, Lon ${cursorCoords.lng.toFixed(4)}`
            : 'Klik peta untuk pasang ROI'}
        </div>

        <MapLegend statistics={result?.statistics} selectedKey={selectedClassKey} onSelectKey={setSelectedClassKey} />
      </main>
      {canCompareImages && imageComparisonOpen && (
        <ImageComparison key={result.analysis_id} result={result} basemap={currentBasemap} onDismiss={() => setImageComparisonOpen(false)} />
      )}
    </div>
  );
}
