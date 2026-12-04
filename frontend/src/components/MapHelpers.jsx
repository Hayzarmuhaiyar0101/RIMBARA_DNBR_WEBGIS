import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Pane, Rectangle, TileLayer, useMap, useMapEvents } from 'react-leaflet';

export const BASEMAPS = [
  {
    id: 'hybrid',
    short: 'Satelit',
    name: 'Google Hybrid (Satelit + Label)',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google',
  },
  {
    id: 'osm',
    short: 'Peta',
    name: 'OpenStreetMap (Peta Jalan)',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  {
    id: 'esri',
    short: 'Polos',
    name: 'Esri World Imagery',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics',
  },
];

export const ANALYSIS_LAYERS = [
  { key: 'severity', short: 'Severity', desc: 'Klasifikasi 7 kelas keparahan (USGS/KLHK)' },
  { key: 'dnbr', short: 'Heatmap dNBR', desc: 'Intensitas perubahan vegetasi kontinu' },
  { key: 'rgb_post', short: 'RGB Post', desc: 'Citra satelit sesudah kebakaran' },
  { key: 'rgb_pre', short: 'RGB Pre', desc: 'Citra satelit sebelum kebakaran' },
];

export const GEE_ATTRIBUTION = 'Sentinel-2 L2A &copy; ESA Copernicus · Google Earth Engine';

export function formToBounds(form) {
  const [minLat, minLon, maxLat, maxLon] = ['min_lat', 'min_lon', 'max_lat', 'max_lon'].map((k) =>
    parseFloat(form[k]),
  );
  if ([minLat, minLon, maxLat, maxLon].some(Number.isNaN)) return null;
  if (minLat >= maxLat || minLon >= maxLon) return null;
  return L.latLngBounds([minLat, minLon], [maxLat, maxLon]);
}

/** Estimasi cepat luas bounding box dalam Hektar di sisi klien. */
export function approxBoundsAreaHa(bounds) {
  if (!bounds) return 0;
  const latMid = ((bounds.getNorth() + bounds.getSouth()) / 2) * (Math.PI / 180);
  const kmH = (bounds.getNorth() - bounds.getSouth()) * 111.32;
  const kmW = (bounds.getEast() - bounds.getWest()) * 111.32 * Math.cos(latMid);
  return Math.max(0, kmH * kmW * 100);
}

export function presetCenter(p) {
  return [(parseFloat(p.min_lat) + parseFloat(p.max_lat)) / 2, (parseFloat(p.min_lon) + parseFloat(p.max_lon)) / 2];
}

export function linkMapViews(left, right) {
  let updating = false;
  const copyView = (source, target, atRest) => {
    if (updating) return;
    const center = source.getCenter();
    const zoom = source.getZoom();
    if (zoom === target.getZoom() && center.equals(target.getCenter())) return;
    // setView emits move synchronously when animation is disabled.
    updating = true;
    try {
      // Leaflet rounds pan offsets to pixels. At rest, also align the fractional
      // center when the two columns have slightly different pixel widths.
      target.setView(center, zoom, { animate: false, reset: atRest });
    } finally {
      updating = false;
    }
  };
  const fromLeft = (event) => copyView(left, right, event.type === 'moveend');
  const fromRight = (event) => copyView(right, left, event.type === 'moveend');
  copyView(left, right, true);
  left.on('move moveend', fromLeft);
  right.on('move moveend', fromRight);
  return () => {
    left.off('move moveend', fromLeft);
    right.off('move moveend', fromRight);
  };
}

export function RoiDrawer({ active, onComplete }) {
  const map = useMap();
  const startRef = useRef(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    const container = map.getContainer();
    if (active) {
      map.dragging.disable();
      container.style.cursor = 'crosshair';
    } else {
      map.dragging.enable();
      container.style.cursor = '';
    }
    return () => {
      map.dragging.enable();
      container.style.cursor = '';
    };
  }, [active, map]);

  useEffect(() => {
    if (!active) return undefined;
    const container = map.getContainer();
    let pointerId = null;
    let start = null;

    const point = (event) => map.mouseEventToLatLng(event);
    const startDraw = (event) => {
      if (event.pointerType === 'mouse' || pointerId !== null) return;
      event.preventDefault();
      pointerId = event.pointerId;
      start = point(event);
      container.setPointerCapture(pointerId);
    };
    const moveDraw = (event) => {
      if (event.pointerId === pointerId) setPreview(L.latLngBounds(start, point(event)));
    };
    const endDraw = (event) => {
      if (event.pointerId !== pointerId) return;
      const bounds = L.latLngBounds(start, point(event));
      pointerId = null;
      setPreview(null);
      if (event.type === 'pointercancel') return;
      if (bounds.getNorth() - bounds.getSouth() < 1e-4 || bounds.getEast() - bounds.getWest() < 1e-4) return;
      onComplete(bounds);
    };

    container.classList.add('roi-drawing');
    container.addEventListener('pointerdown', startDraw);
    container.addEventListener('pointermove', moveDraw);
    container.addEventListener('pointerup', endDraw);
    container.addEventListener('pointercancel', endDraw);
    return () => {
      container.classList.remove('roi-drawing');
      container.removeEventListener('pointerdown', startDraw);
      container.removeEventListener('pointermove', moveDraw);
      container.removeEventListener('pointerup', endDraw);
      container.removeEventListener('pointercancel', endDraw);
      if (pointerId !== null && container.hasPointerCapture(pointerId)) container.releasePointerCapture(pointerId);
      startRef.current = null;
      setPreview(null);
    };
  }, [active, map, onComplete]);

  useMapEvents({
    mousedown(e) {
      if (!active) return;
      startRef.current = e.latlng;
      setPreview(L.latLngBounds(e.latlng, e.latlng));
    },
    mousemove(e) {
      if (!active || !startRef.current) return;
      setPreview(L.latLngBounds(startRef.current, e.latlng));
    },
    mouseup(e) {
      if (!active || !startRef.current) return;
      const bounds = L.latLngBounds(startRef.current, e.latlng);
      startRef.current = null;
      setPreview(null);
      if (bounds.getNorth() - bounds.getSouth() < 1e-4 || bounds.getEast() - bounds.getWest() < 1e-4) return;
      onComplete(bounds);
    },
  });

  return preview ? (
    <Rectangle
      bounds={preview}
      pathOptions={{ color: 'var(--roi-line)', className: 'roi-outline', weight: 3, dashArray: '6 4', fillOpacity: 0.16 }}
      interactive={false}
    />
  ) : null;
}

/**
 * Layer pembanding geser (Swipe kiri vs kanan) di dalam Leaflet.
 */
export function SwipeCompareLayers({ leftUrl, rightUrl, splitPct, opacity, attribution, layerKey }) {
  const map = useMap();

  useEffect(() => {
    const updateClip = () => {
      const leftPane = map.getPane('swipe-left');
      const rightPane = map.getPane('swipe-right');
      if (!leftPane || !rightPane) return;

      const size = map.getSize();
      const nw = map.containerPointToLayerPoint([0, 0]);
      const se = map.containerPointToLayerPoint([size.x, size.y]);
      const splitX = nw.x + (size.x * splitPct) / 100;

      leftPane.style.clip = `rect(${nw.y}px, ${splitX}px, ${se.y}px, ${nw.x}px)`;
      rightPane.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${splitX}px)`;
    };

    updateClip();
    map.on('move zoom resize', updateClip);
    return () => {
      map.off('move zoom resize', updateClip);
    };
  }, [map, splitPct]);

  return (
    <>
      <Pane name="swipe-left" style={{ zIndex: 401 }}>
        <TileLayer key={`left-${layerKey}`} url={leftUrl} opacity={opacity} attribution={attribution} maxZoom={19} />
      </Pane>
      <Pane name="swipe-right" style={{ zIndex: 402 }}>
        <TileLayer key={`right-${layerKey}`} url={rightUrl} opacity={opacity} attribution={attribution} maxZoom={19} />
      </Pane>
    </>
  );
}

export function SwipeDivider({ splitPct, onChange }) {
  const moveDivider = (event) => {
    const { left, width } = event.currentTarget.parentElement.getBoundingClientRect();
    if (width) onChange(Math.max(8, Math.min(92, (event.clientX - left) * 100 / width)));
  };

  return (
    <div
      className="swipe-divider"
      role="slider"
      aria-label="Posisi pembatas Swipe"
      aria-valuemin={8}
      aria-valuemax={92}
      aria-valuenow={Math.round(splitPct)}
      tabIndex={0}
      style={{ left: `${splitPct}%` }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        moveDivider(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) moveDivider(event);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        onChange(Math.max(8, Math.min(92, splitPct + (event.key === 'ArrowLeft' ? -2 : 2))));
      }}
    >
      <div className="swipe-handle" title="Geser untuk membandingkan">⇄</div>
    </div>
  );
}

/** Menangkap koordinat kursor & klik titik pada peta untuk fitur "Buat ROI di sini". */
export function MapPointerEvents({ drawMode, onHover, onMapClick }) {
  useMapEvents({
    mousemove(e) {
      onHover({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mouseout() {
      onHover(null);
    },
    click(e) {
      if (drawMode) return;
      onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

export function FitBounds({ bounds, trigger }) {
  const map = useMap();
  useEffect(() => {
    if (bounds) map.fitBounds(bounds, { padding: [55, 55] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger, map]);
  return null;
}

/** Zoom in/out programatik untuk tombol kontrol peta kustom. */
export function MapZoomBridge({ zoomRef }) {
  const map = useMap();
  useEffect(() => {
    zoomRef.current = {
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
      resetIndonesia: () => map.setView([-2.5, 118], 5, { animate: true }),
    };
  }, [map, zoomRef]);
  return null;
}

export function InvalidateMapSize({ dep }) {
  const map = useMap();
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 260);
    return () => clearTimeout(id);
  }, [dep, map]);
  return null;
}

export function EscapeHandler({ active, onCancel }) {
  useEffect(() => {
    if (!active) return undefined;
    const handler = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active, onCancel]);
  return null;
}
