import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, Pane, Rectangle, ScaleControl, TileLayer } from 'react-leaflet';
import { GEE_ATTRIBUTION, SwipeCompareLayers, SwipeDivider, formToBounds, linkMapViews } from './MapHelpers.jsx';

const MOBILE_QUERY = '(max-width: 760px)';
const PERIODS = [
  { key: 'pre', label: 'Sebelum Kebakaran', layer: 'rgb_pre' },
  { key: 'post', label: 'Sesudah Kebakaran', layer: 'rgb_post' },
];
const OUTLINE = { color: 'var(--roi-line)', className: 'roi-outline', weight: 3, fill: false };

function PeriodLabel({ period, request }) {
  return (
    <div className="comparison-period">
      <h3>{period.label}</h3>
      <span>{request[`${period.key}_fire_start`]} – {request[`${period.key}_fire_end`]}</span>
    </div>
  );
}

function ComparisonMaps({ result, basemap, narrow }) {
  const [left, setLeft] = useState(null);
  const [right, setRight] = useState(null);
  const [splitPct, setSplitPct] = useState(50);
  const { request, layers } = result;
  const bounds = useMemo(() => formToBounds(request), [request]);
  const attribution = result.is_demo ? 'Simulasi dNBR · Rimbara' : GEE_ATTRIBUTION;
  useEffect(() => {
    if (left && right) return linkMapViews(left, right);
  }, [left, right]);

  return (
    <div className={narrow ? 'comparison-maps comparison-swipe' : 'comparison-maps'}>
      {(narrow ? [PERIODS[0]] : PERIODS).map((period, index) => (
        <section key={period.key} className="comparison-column" aria-label={narrow ? 'Perbandingan Swipe' : period.label}>
          <div className="comparison-periods">
            <PeriodLabel period={period} request={request} />
            {narrow && <PeriodLabel period={PERIODS[1]} request={request} />}
          </div>
          <div className="comparison-canvas">
            <MapContainer
              className="map"
              ref={index === 0 ? setLeft : setRight}
              bounds={bounds}
              boundsOptions={{ padding: [20, 20], maxZoom: 18 }}
              minZoom={4}
              maxZoom={19}
              zoomAnimation={false}
            >
              <TileLayer url={basemap.url} subdomains={basemap.subdomains ?? 'abc'} attribution={basemap.attribution} maxZoom={19} />
              {narrow ? (
                <SwipeCompareLayers
                  leftUrl={layers.rgb_pre}
                  rightUrl={layers.rgb_post}
                  splitPct={splitPct}
                  opacity={1}
                  attribution={attribution}
                  layerKey={result.analysis_id}
                />
              ) : (
                <TileLayer url={layers[period.layer]} attribution={attribution} zIndex={400} maxZoom={19} />
              )}
              <Pane name="comparison-roi" style={{ zIndex: 450, pointerEvents: 'none' }}>
                {request.roi_geojson
                  ? <GeoJSON data={request.roi_geojson} style={OUTLINE} interactive={false} />
                  : <Rectangle bounds={bounds} pathOptions={OUTLINE} interactive={false} />}
              </Pane>
              <ScaleControl position="bottomleft" imperial={false} />
            </MapContainer>
            {narrow && <SwipeDivider splitPct={splitPct} onChange={setSplitPct} />}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function ImageComparison({ result, basemap, onDismiss }) {
  const dialogRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    // Leaflet measures the visible dialog when it fits the analysis bounds.
    setReady(true);
    return () => dialog.close();
  }, []);
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);

  return (
    <dialog ref={dialogRef} className="comparison-dialog" aria-labelledby="comparison-title"
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
      <header className="comparison-header">
        <div>
          <h2 id="comparison-title">Bandingkan Citra</h2>
          {result.name && <p>{result.name}</p>}
        </div>
        <button type="button" className="btn" onClick={onDismiss}>Tutup</button>
      </header>
      {ready && <ComparisonMaps key={narrow ? 'swipe' : 'pair'} result={result} basemap={basemap} narrow={narrow} />}
    </dialog>
  );
}
