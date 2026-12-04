import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SEVERITY_LABEL_BY_KEY, SEVERITY_SHORT_BY_KEY, formatHa } from '../constants/severity.js';
import { IconColumns, IconDownload } from './Icons.jsx';

const BURNED_KEYS = new Set(['low', 'moderate_low', 'moderate_high', 'high']);

const CLASS_HINTS = {
  high_regrowth: 'Vegetasi tumbuh kembali sangat lebat dibanding periode awal.',
  low_regrowth: 'Vegetasi mengalami pertumbuhan kembali ringan.',
  unburned: 'Kondisi lahan relatif stabil dan tidak terindikasi terbakar.',
  low: 'Kerusakan ringan (biasanya kebakaran permukaan / serasah).',
  moderate_low: 'Kerusakan sedang-rendah; sebagian tajuk mulai terdampak.',
  moderate_high: 'Kerusakan sedang-tinggi; vegetasi terbakar cukup signifikan.',
  high: 'Kerusakan berat / hangus total menjadi arang dan tanah terbuka.',
};

const tooltipStyle = {
  backgroundColor: 'var(--panel)',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  fontSize: '0.78rem',
  color: 'var(--text)',
};

/** Animasi angka naik halus saat hasil analisis baru dimuat. */
function useCountUp(target, duration = 650) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    const end = Number(target ?? 0);
    if (!Number.isFinite(end)) return undefined;
    let raf = 0;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(end * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return val;
}

export default function StatsPanel({ result, selectedKey, onSelectKey, onExport, onCompareImages, error, panelRef }) {
  const [view, setView] = useState('charts'); // 'charts' | 'table'
  const s = result.statistics;

  const animRoi = useCountUp(s.roi_area_ha);
  const animBurned = useCountUp(s.burned_area_ha);
  const animBurnPct = useCountUp(s.burned_percentage);

  const classes = s.classes.map((c) => ({
    ...c,
    label: SEVERITY_LABEL_BY_KEY[c.key] ?? c.label,
    shortLabel: SEVERITY_SHORT_BY_KEY[c.key] ?? c.label,
  }));
  const burned = classes.filter((c) => BURNED_KEYS.has(c.key) && c.area_ha > 0);
  const pieData = burned.length ? burned : classes.filter((c) => c.area_ha > 0);
  const selectedClass = classes.find((c) => c.key === selectedKey);

  const toggleClass = (key) => onSelectKey?.(selectedKey === key ? null : key);

  return (
    <section className="card results" ref={panelRef}>
      <div className="section-head">
        <h2>Hasil</h2>
        <span className={`badge ${result.is_demo ? 'badge-demo' : 'badge-gee'}`}>
          {result.is_demo ? 'MODE DEMO' : 'SENTINEL-2 GEE'}
        </span>
      </div>

      {result.name && <p className="hint" style={{ color: 'var(--text)', fontWeight: 600 }}>{result.name}</p>}

      <div className="kpis">
        <Kpi label="Luas Terindikasi Terbakar" value={formatHa(animBurned)} accent />
        <Kpi label="Persentase dari Area Valid" value={`${animBurnPct.toFixed(2)}%`} />
        <Kpi label="Luas Area Valid" value={formatHa(s.valid_area_ha)} />
      </div>
      <div className="kpis kpis-secondary">
        <Kpi label="Luas ROI" value={formatHa(animRoi)} />
        <Kpi label="Rata-rata dNBR" value={s.dnbr_mean?.toFixed(3) ?? '–'} />
        <Kpi label="Ter-mask (awan/air)" value={formatHa(s.masked_area_ha)} />
      </div>

      {onCompareImages && (
        <button type="button" className="btn icon-inline-center" aria-haspopup="dialog" onClick={onCompareImages}>
          <IconColumns size={16} /> Bandingkan Citra
        </button>
      )}

      {/* Stacked bar proporsi seluruh 7 kelas (klik segmen untuk sorot) */}
      <div className="stacked-wrap">
        <div className="stacked-bar" title="Klik segmen warna untuk melihat detail kelas">
          {classes.map(
            (c) =>
              c.percentage > 0.2 && (
                <button
                  key={c.key}
                  type="button"
                  className={`stacked-seg ${selectedKey === c.key ? 'stacked-seg-active' : ''}`}
                  style={{
                    width: `${c.percentage}%`,
                    background: c.color,
                    opacity: selectedKey && selectedKey !== c.key ? 0.35 : 1,
                  }}
                  onClick={() => toggleClass(c.key)}
                  title={`${c.label}: ${formatHa(c.area_ha)} (${c.percentage.toFixed(1)}%)`}
                />
              ),
          )}
        </div>
        <span className="stacked-hint">Klik grafik, segmen, atau baris untuk sorot detail kelas</span>
      </div>

      {selectedClass && (
        <div className="class-callout" style={{ borderLeftColor: selectedClass.color }}>
          <div className="callout-head">
            <strong>{selectedClass.label}</strong>
            <button type="button" className="icon-btn" onClick={() => onSelectKey?.(null)} title="Tutup sorotan">
              ✖
            </button>
          </div>
          <div className="callout-stats">
            {formatHa(selectedClass.area_ha)} ({selectedClass.percentage.toFixed(2)}%)
          </div>
          <p>{CLASS_HINTS[selectedClass.key]}</p>
        </div>
      )}

      {/* Sub-tab Grafik vs Tabel Rincian */}
      <div className="subtabs">
        <button type="button" className={`subtab ${view === 'charts' ? 'subtab-active' : ''}`} onClick={() => setView('charts')}>
          Grafik Visual
        </button>
        <button type="button" className={`subtab ${view === 'table' ? 'subtab-active' : ''}`} onClick={() => setView('table')}>
          Tabel & Nilai dNBR
        </button>
      </div>

      {view === 'charts' ? (
        <>
          <h3>{burned.length ? 'Komposisi Area Terbakar' : 'Komposisi Area'}</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={210}>
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="area_ha"
                  nameKey="label"
                  innerRadius={44}
                  outerRadius={78}
                  paddingAngle={2}
                  onClick={(entry) => toggleClass(entry.key)}
                  style={{ cursor: 'pointer' }}
                >
                  {pieData.map((c) => (
                    <Cell
                      key={c.key}
                      fill={c.color}
                      stroke="var(--panel)"
                      strokeWidth={selectedKey === c.key ? 3 : 1}
                      opacity={selectedKey && selectedKey !== c.key ? 0.35 : 1}
                    />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--text)' }} formatter={(v) => formatHa(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <h3>Luas per Kelas Keparahan (ha)</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={225}>
              <BarChart data={classes} margin={{ top: 5, right: 5, left: 0, bottom: 50 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="shortLabel" angle={-35} textAnchor="end" interval={0} tick={{ fontSize: 10, fill: 'var(--muted)' }} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--muted)' }} tickFormatter={(v) => v.toLocaleString('id-ID')} />
                <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--text)' }} formatter={(v) => formatHa(v)} cursor={{ fill: 'var(--bg)' }} />
                <Bar dataKey="area_ha" name="Luas" radius={[4, 4, 0, 0]} onClick={(entry) => toggleClass(entry.key)} style={{ cursor: 'pointer' }}>
                  {classes.map((c) => (
                    <Cell key={c.key} fill={c.color} opacity={selectedKey && selectedKey !== c.key ? 0.35 : 1} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <>
          <table className="stats-table">
            <thead>
              <tr>
                <th>Kelas</th>
                <th>Luas</th>
                <th>%</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => {
                const active = selectedKey === c.key;
                return (
                  <tr
                    key={c.key}
                    className={`stats-row ${active ? 'stats-row-active' : ''}`}
                    onClick={() => toggleClass(c.key)}
                  >
                    <td>
                      <span className="swatch" style={{ background: c.color }} /> {c.label}
                    </td>
                    <td>{formatHa(c.area_ha)}</td>
                    <td>{c.percentage.toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="dnbr-metrics">
            <span>Min: <b>{s.dnbr_min?.toFixed(3) ?? '–'}</b></span>
            <span>Mean: <b>{s.dnbr_mean?.toFixed(3) ?? '–'}</b></span>
            <span>Max: <b>{s.dnbr_max?.toFixed(3) ?? '–'}</b></span>
            <span>Std: <b>{s.dnbr_std?.toFixed(3) ?? '–'}</b></span>
          </div>
        </>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-secondary icon-inline" onClick={() => onExport('pdf')}>
          <IconDownload size={13} /> PDF
        </button>
        <button type="button" className="btn btn-secondary icon-inline" onClick={() => onExport('csv')}>
          <IconDownload size={13} /> CSV
        </button>
        <button type="button" className="btn btn-secondary icon-inline" onClick={() => onExport('geojson')}>
          <IconDownload size={13} /> GeoJSON
        </button>
      </div>
      {error && <p className="alert alert-error" role="alert">{error}</p>}
    </section>
  );
}

function Kpi({ label, value, accent }) {
  return (
    <div className={`kpi ${accent ? 'kpi-accent' : ''}`}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
    </div>
  );
}
