import { useState } from 'react';
import { DNBR_GRADIENT, SEVERITY_CLASSES, formatHa } from '../constants/severity.js';

export default function MapLegend({ statistics, selectedKey, onSelectKey }) {
  const [collapsed, setCollapsed] = useState(true);
  const byKey = Object.fromEntries((statistics?.classes ?? []).map((c) => [c.key, c]));

  return (
    <div className={`legend ${collapsed ? 'legend-collapsed' : ''}`}>
      <div className="legend-head">
        <h3>Legenda dNBR</h3>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Tampilkan legenda' : 'Lipat legenda'}
        >
          {collapsed ? '+' : '−'}
        </button>
      </div>

      {!collapsed && (
        <>
          <ul>
            {SEVERITY_CLASSES.map((c) => {
              const stat = byKey[c.key];
              const active = selectedKey === c.key;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    className={`legend-item ${active ? 'legend-item-active' : ''}`}
                    onClick={() => onSelectKey?.(active ? null : c.key)}
                    title={`Klik untuk sorot kelas ${c.label} (${c.range})`}
                  >
                    <span className="swatch" style={{ background: c.color }} />
                    <span className="legend-label">{c.label}</span>
                    <span className="legend-range">
                      {stat ? `${stat.percentage.toFixed(1)}%` : c.range}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {statistics && selectedKey && byKey[selectedKey] && (
            <div className="legend-detail">
              <b>{byKey[selectedKey].label}:</b> {formatHa(byKey[selectedKey].area_ha)} (
              {byKey[selectedKey].percentage.toFixed(2)}%)
            </div>
          )}

          <h3>Heatmap dNBR</h3>
          <div className="gradient" style={{ background: `linear-gradient(to right, ${DNBR_GRADIENT.join(',')})` }} />
          <div className="gradient-labels">
            <span>-0.5 (Tumbuh)</span>
            <span>0.25</span>
            <span>1.0 (Parah)</span>
          </div>
        </>
      )}
    </div>
  );
}
