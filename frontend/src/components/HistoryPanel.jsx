import { useMemo, useState } from 'react';
import { formatHa } from '../constants/severity.js';
import { IconRefresh, IconSearch, IconTrash } from './Icons.jsx';

export default function HistoryPanel({ items, activeId, loading, onSelect, onDelete, onRefresh }) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'gee' | 'demo'

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === 'gee' && item.is_demo) return false;
      if (filterMode === 'demo' && !item.is_demo) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, filterMode]);

  return (
    <section className="card">
      <div className="section-head">
        <h2>Riwayat Analisis ({filtered.length})</h2>
        <button type="button" className="btn btn-sm icon-inline" onClick={onRefresh} disabled={loading}>
          <IconRefresh size={13} /> Muat Ulang
        </button>
      </div>

      {items.length > 0 && (
        <div className="history-controls">
          <div className="search-wrap">
            <IconSearch size={13} className="search-icon" />
            <input
              type="text"
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter nama lokasi…"
            />
          </div>
          <div className="year-chips">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'gee', label: 'Sentinel-2 GEE' },
              { id: 'demo', label: 'Demo' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip ${filterMode === f.id ? 'chip-active' : ''}`}
                onClick={() => setFilterMode(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="hint">
          {items.length === 0
            ? 'Belum ada riwayat analisis tersimpan. Jalankan analisis pertama untuk menyimpannya.'
            : 'Tidak ada riwayat yang cocok dengan filter.'}
        </p>
      ) : (
        <div className="history-list">
          {filtered.map((item) => {
            const active = item.id === activeId;
            return (
              <div
                key={item.id}
                className={`history-item ${active ? 'history-item-active' : ''}`}
                onClick={() => onSelect(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onSelect(item.id)}
              >
                <div className="history-top">
                  <strong className="history-title">{item.name}</strong>
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger"
                    title="Hapus riwayat"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(item.id);
                    }}
                  >
                    <IconTrash size={14} />
                  </button>
                </div>

                <div className="badge-row">
                  <span className={`badge ${item.is_demo ? 'badge-demo' : 'badge-gee'}`}>
                    {item.is_demo ? 'DEMO' : 'GEE'}
                  </span>
                  {item.has_custom_polygon && <span className="badge badge-poly">Poligon</span>}
                  <span className="history-date">
                    {new Date(item.created_at).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                <div className="history-meta">
                  <span>
                    Terbakar: <b>{formatHa(item.burned_area_ha)}</b> ({item.burned_percentage.toFixed(1)}%)
                  </span>
                  <span>ROI: {formatHa(item.roi_area_ha)}</span>
                </div>

                {/* Progress bar mini rasio area terbakar */}
                <div className="mini-bar">
                  <div
                    className="mini-bar-fill"
                    style={{ width: `${Math.min(100, Math.max(2, item.burned_percentage))}%` }}
                  />
                </div>

                <div className="history-dates">
                  Pre: {item.pre_fire_start} → Post: {item.post_fire_end}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
