"""Mode Demo deterministik untuk menguji dashboard Rimbara tanpa otentikasi GEE.

Menghasilkan:
  - Statistik luas per kelas keparahan yang realistis sesuai luas ROI sebenarnya.
  - Tile PNG on-the-fly (256x256) untuk keempat layer (rgb_pre, rgb_post, dnbr, severity)
    dengan pola bekas kebakaran (burn scar) prosedural yang dibatasi ke koordinat ROI.
"""
from __future__ import annotations

import hashlib
import io
import math
import random
from datetime import datetime, timezone
from urllib.parse import urlencode

import numpy as np
from PIL import Image

from core.config import get_settings
from core.severity import BURNED_CLASS_IDS, SEVERITY_CLASSES
from models.schemas import AnalyzeRequest
from services.geo_utils import bbox_area_ha

TILE_SIZE = 256


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


SEVERITY_RGB = np.array([_hex_to_rgb(c["color"]) for c in SEVERITY_CLASSES], dtype=np.uint8)
DNBR_PALETTE_RGB = np.array(
    [
        _hex_to_rgb(c)
        for c in ["1a9850", "91cf60", "d9ef8b", "ffffbf", "fee08b", "fdae61", "f46d43", "d73027", "a50026"]
    ],
    dtype=np.float32,
)


def _seed_from_request(req: AnalyzeRequest) -> int:
    key = (
        f"{req.min_lat:.4f}:{req.min_lon:.4f}:{req.max_lat:.4f}:{req.max_lon:.4f}:"
        f"{req.pre_fire_start}:{req.post_fire_end}"
    )
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)


def _tile_bounds_lonlat(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    """Konversi indeks tile XYZ (Web Mercator) ke (lon_min, lat_min, lon_max, lat_max)."""
    n = 2.0**z
    lon_min = x / n * 360.0 - 180.0
    lon_max = (x + 1) / n * 360.0 - 180.0
    lat_max = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    lat_min = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return lon_min, lat_min, lon_max, lat_max


def _synthetic_dnbr_field(
    lons: np.ndarray,
    lats: np.ndarray,
    min_lon: float,
    min_lat: float,
    max_lon: float,
    max_lat: float,
    seed: int,
) -> np.ndarray:
    """Bangkitkan medan dNBR prosedural (-0.4 .. 0.95) dengan 2-3 pusat bekas kebakaran."""
    rng = random.Random(seed)
    w = max(max_lon - min_lon, 1e-6)
    h = max(max_lat - min_lat, 1e-6)
    u = (lons - min_lon) / w  # 0..1
    v = (lats - min_lat) / h  # 0..1

    # Variasi latar belakang (unburned & sedikit regrowth)
    p1 = rng.uniform(0, 6.28)
    p2 = rng.uniform(0, 6.28)
    noise = (
        0.10 * np.sin(u * 11.0 + p1) * np.cos(v * 9.0 + p2)
        + 0.06 * np.sin((u + v) * 23.0 + p1)
        + 0.04 * np.cos((u - v) * 37.0 + p2)
    )
    field = -0.02 + noise

    # Tambahkan 3 kantong kebakaran elips tidak beraturan
    for _ in range(3):
        cx = rng.uniform(0.22, 0.78)
        cy = rng.uniform(0.22, 0.78)
        rx = rng.uniform(0.12, 0.28)
        ry = rng.uniform(0.10, 0.25)
        peak = rng.uniform(0.55, 0.92)
        dist2 = ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2
        warp = 0.25 * np.sin(u * 19.0 + cx * 10.0) * np.cos(v * 17.0 + cy * 10.0)
        blob = peak * np.exp(-np.maximum(dist2 + warp, 0.0) * 1.45)
        field = np.maximum(field, blob + noise * 0.5)

    return np.clip(field, -0.5, 1.0)


def render_demo_tile(
    layer: str,
    z: int,
    x: int,
    y: int,
    min_lon: float,
    min_lat: float,
    max_lon: float,
    max_lat: float,
    seed: int,
) -> bytes:
    """Render tile PNG 256x256 transparan di luar ROI."""
    t_lon_min, t_lat_min, t_lon_max, t_lat_max = _tile_bounds_lonlat(z, x, y)

    # Cepat return tile transparan jika tidak beririsan dengan ROI
    if t_lon_max < min_lon or t_lon_min > max_lon or t_lat_max < min_lat or t_lat_min > max_lat:
        img = Image.new("RGBA", (TILE_SIZE, TILE_SIZE), (0, 0, 0, 0))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    xs = np.linspace(t_lon_min, t_lon_max, TILE_SIZE, endpoint=False) + (t_lon_max - t_lon_min) / (2 * TILE_SIZE)
    ys = np.linspace(t_lat_max, t_lat_min, TILE_SIZE, endpoint=False) - (t_lat_max - t_lat_min) / (2 * TILE_SIZE)
    lons, lats = np.meshgrid(xs, ys)

    mask = (lons >= min_lon) & (lons <= max_lon) & (lats >= min_lat) & (lats <= max_lat)
    rgba = np.zeros((TILE_SIZE, TILE_SIZE, 4), dtype=np.uint8)

    if np.any(mask):
        dnbr = _synthetic_dnbr_field(lons, lats, min_lon, min_lat, max_lon, max_lat, seed)

        if layer == "severity":
            idx = np.zeros_like(dnbr, dtype=np.int32)
            idx[dnbr >= -0.250] = 1
            idx[dnbr >= -0.100] = 2
            idx[dnbr >= 0.100] = 3
            idx[dnbr >= 0.270] = 4
            idx[dnbr >= 0.440] = 5
            idx[dnbr >= 0.660] = 6
            rgb = SEVERITY_RGB[idx]
        elif layer == "dnbr":
            t = np.clip((dnbr + 0.5) / 1.5, 0.0, 1.0) * (len(DNBR_PALETTE_RGB) - 1)
            lo = np.floor(t).astype(np.int32)
            hi = np.minimum(lo + 1, len(DNBR_PALETTE_RGB) - 1)
            frac = (t - lo)[..., None]
            rgb = ((1.0 - frac) * DNBR_PALETTE_RGB[lo] + frac * DNBR_PALETTE_RGB[hi]).astype(np.uint8)
        elif layer == "rgb_pre":
            # Kanopi hutan hijau alami
            tex = np.sin(lons * 420.0) * np.cos(lats * 420.0) * 14.0
            r = np.clip(38 + tex, 15, 95)
            g = np.clip(92 + tex * 1.4, 45, 145)
            b = np.clip(42 + tex * 0.8, 20, 85)
            rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)
        else:  # rgb_post
            tex = np.sin(lons * 420.0) * np.cos(lats * 420.0) * 14.0
            burn = np.clip((dnbr - 0.12) / 0.65, 0.0, 1.0)
            r = np.clip((38 + tex) * (1 - burn) + (68 + tex * 0.5) * burn, 15, 130)
            g = np.clip((92 + tex * 1.4) * (1 - burn) + (46 + tex * 0.4) * burn, 18, 145)
            b = np.clip((42 + tex * 0.8) * (1 - burn) + (34 + tex * 0.3) * burn, 15, 95)
            rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)

        rgba[mask, :3] = rgb[mask]
        rgba[mask, 3] = 230

    img = Image.fromarray(rgba, mode="RGBA")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def run_demo_analysis(req: AnalyzeRequest) -> dict:
    """Jalankan analisis dNBR simulasi deterministik sesuai luas ROI nyata."""
    settings = get_settings()
    seed = _seed_from_request(req)
    rng = random.Random(seed)

    roi_area = bbox_area_ha(req.min_lon, req.min_lat, req.max_lon, req.max_lat, req.roi_geojson)
    masked_ratio = rng.uniform(0.04, 0.11)
    valid_area = roi_area * (1.0 - masked_ratio)
    masked_area = roi_area - valid_area

    # Sampling grid 96x96 dari medan dNBR yang sama agar statistik sinkron dengan visual peta
    xs = np.linspace(req.min_lon, req.max_lon, 96)
    ys = np.linspace(req.min_lat, req.max_lat, 96)
    lons, lats = np.meshgrid(xs, ys)
    dnbr = _synthetic_dnbr_field(lons, lats, req.min_lon, req.min_lat, req.max_lon, req.max_lat, seed)

    total_px = dnbr.size
    classes = []
    burned_area = 0.0

    for cls in SEVERITY_CLASSES:
        cond = np.ones_like(dnbr, dtype=bool)
        if cls["min"] is not None:
            cond &= dnbr >= cls["min"]
        if cls["max"] is not None:
            cond &= dnbr < cls["max"]
        frac = float(np.sum(cond)) / total_px
        area = valid_area * frac
        if cls["id"] in BURNED_CLASS_IDS:
            burned_area += area
        classes.append(
            {
                "class_id": cls["id"],
                "key": cls["key"],
                "label": cls["label"],
                "color": cls["color"],
                "min": cls["min"],
                "max": cls["max"],
                "area_ha": round(area, 2),
                "percentage": round(frac * 100.0, 2),
            }
        )

    qs = urlencode(
        {
            "min_lon": f"{req.min_lon:.6f}",
            "min_lat": f"{req.min_lat:.6f}",
            "max_lon": f"{req.max_lon:.6f}",
            "max_lat": f"{req.max_lat:.6f}",
            "seed": seed,
        }
    )

    layers = {
        "rgb_pre": f"/api/v1/demo-tiles/rgb_pre/{{z}}/{{x}}/{{y}}.png?{qs}",
        "rgb_post": f"/api/v1/demo-tiles/rgb_post/{{z}}/{{x}}/{{y}}.png?{qs}",
        "dnbr": f"/api/v1/demo-tiles/dnbr/{{z}}/{{x}}/{{y}}.png?{qs}",
        "severity": f"/api/v1/demo-tiles/severity/{{z}}/{{x}}/{{y}}.png?{qs}",
    }

    return {
        "is_demo": True,
        "request": req,
        "image_count": {"pre": rng.randint(5, 11), "post": rng.randint(4, 9)},
        "layers": layers,
        "statistics": {
            "classes": classes,
            "roi_area_ha": round(roi_area, 2),
            "valid_area_ha": round(valid_area, 2),
            "masked_area_ha": round(masked_area, 2),
            "burned_area_ha": round(burned_area, 2),
            "burned_percentage": round(burned_area / valid_area * 100, 2) if valid_area else 0.0,
            "dnbr_mean": round(float(np.mean(dnbr)), 4),
            "dnbr_min": round(float(np.min(dnbr)), 4),
            "dnbr_max": round(float(np.max(dnbr)), 4),
            "dnbr_std": round(float(np.std(dnbr)), 4),
        },
        "scale_m": settings.analysis_scale,
        "generated_at": datetime.now(timezone.utc),
    }
