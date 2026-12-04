const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

async function parseError(res) {
  try {
    const body = await res.json();
    if (Array.isArray(body.detail)) {
      return body.detail.map((d) => d.msg?.replace(/^Value error, /, '') ?? JSON.stringify(d)).join('; ');
    }
    return body.detail ?? res.statusText;
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

export async function getHealth() {
  const res = await fetch(`${API_BASE}/api/v1/health`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function searchLocation(query) {
  const res = await fetch(`${API_BASE}/api/v1/geocode?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function analyzeDnbr(payload, signal) {
  const res = await fetch(`${API_BASE}/api/v1/analyze-dnbr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function uploadRoiFile(file) {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_BASE}/api/v1/roi/upload`, {
    method: 'POST',
    body,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function listAnalyses() {
  const res = await fetch(`${API_BASE}/api/v1/analyses`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function getAnalysis(id) {
  const res = await fetch(`${API_BASE}/api/v1/analyses/${id}`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteAnalysis(id) {
  const res = await fetch(`${API_BASE}/api/v1/analyses/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function exportResult(result, fmt = 'csv') {
  const res = await fetch(`${API_BASE}/api/v1/export?fmt=${fmt}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const filename = disposition.match(/filename="(.+)"/)?.[1] ?? `rimbara_dnbr.${fmt}`;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
