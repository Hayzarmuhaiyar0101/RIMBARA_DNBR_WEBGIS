"""Layanan pendukung Google Earth Engine (autentikasi, statistik luas, & URL tile).

Catatan: Inti algoritma Pengolahan Citra Digital (cloud masking, NBR, dNBR,
klasifikasi severity) dipisahkan ke `backend/pcd_dnbr.py` agar mudah dibaca.
"""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timezone

import ee

from core.config import get_settings
from core.severity import BURNED_CLASS_IDS, SEVERITY_BY_ID, SEVERITY_CLASSES
from models.schemas import AnalyzeRequest
from pcd_dnbr import classify_severity, compute_dnbr, get_s2_collection

logger = logging.getLogger(__name__)

# Parameter visualisasi (Pseudo-coloring)
RGB_VIS = {"bands": ["B4", "B3", "B2"], "min": 0.0, "max": 0.3, "gamma": 1.3}
DNBR_VIS = {
    "min": -0.5,
    "max": 1.0,
    "palette": ["1a9850", "91cf60", "d9ef8b", "ffffbf", "fee08b", "fdae61", "f46d43", "d73027", "a50026"],
}
SEVERITY_VIS = {
    "min": 1,
    "max": len(SEVERITY_CLASSES),
    "palette": [c["color"].lstrip("#") for c in SEVERITY_CLASSES],
}


class GEENotInitializedError(RuntimeError):
    pass


class NoImageryError(RuntimeError):
    pass


_init_lock = threading.Lock()
_initialized = False
_init_error: str | None = None


def initialize_ee() -> bool:
    """Inisialisasi Earth Engine (Service Account atau kredensial user)."""
    global _initialized, _init_error
    with _init_lock:
        if _initialized:
            return True
        settings = get_settings()
        try:
            if settings.gee_service_account and settings.gee_private_key_path:
                credentials = ee.ServiceAccountCredentials(
                    settings.gee_service_account, settings.gee_private_key_path
                )
                ee.Initialize(credentials=credentials, project=settings.gee_project)
                logger.info("Earth Engine diinisialisasi via Service Account %s", settings.gee_service_account)
            else:
                ee.Initialize(project=settings.gee_project)
                logger.info("Earth Engine diinisialisasi via kredensial user (project=%s)", settings.gee_project)
            _initialized = True
            _init_error = None
        except Exception as exc:  # noqa: BLE001
            _init_error = str(exc)
            logger.warning("Gagal inisialisasi Earth Engine: %s", exc)
        return _initialized


def ee_status() -> dict:
    return {"initialized": _initialized, "error": _init_error}


def ensure_initialized() -> None:
    if not initialize_ee():
        raise GEENotInitializedError(
            f"Google Earth Engine belum terautentikasi: {_init_error}. Lihat README bagian otentikasi GEE."
        )


def tile_url(image: ee.Image, vis: dict) -> str:
    """Ekstrak URL template XYZ ({z}/{x}/{y}) dari getMapId untuk Leaflet."""
    return image.getMapId(vis)["tile_fetcher"].url_format


def compute_statistics(dnbr: ee.Image, severity: ee.Image, geom: ee.Geometry, scale: int) -> dict:
    """Hitung luas per kelas keparahan (ha) + statistik dNBR."""
    area_ha = ee.Image.pixelArea().divide(10_000).updateMask(severity.mask()).rename("area_ha")
    common = {"geometry": geom, "scale": scale, "maxPixels": 1e13, "tileScale": 4}

    grouped = area_ha.addBands(severity).reduceRegion(
        reducer=ee.Reducer.sum().group(groupField=1, groupName="class_id"), **common
    )
    dnbr_reducer = (
        ee.Reducer.mean()
        .combine(ee.Reducer.minMax(), sharedInputs=True)
        .combine(ee.Reducer.stdDev(), sharedInputs=True)
    )
    dnbr_stats = dnbr.reduceRegion(reducer=dnbr_reducer, **common)

    info = ee.Dictionary(
        {
            "groups": grouped.get("groups"),
            "dnbr": dnbr_stats,
            "roi_area_ha": geom.area(maxError=1).divide(10_000),
        }
    ).getInfo()

    area_by_class = {int(g["class_id"]): float(g["sum"]) for g in (info.get("groups") or [])}
    valid_area = sum(area_by_class.values())
    roi_area = float(info["roi_area_ha"])
    burned_area = sum(a for cid, a in area_by_class.items() if cid in BURNED_CLASS_IDS)

    classes = []
    for cls in SEVERITY_CLASSES:
        area = area_by_class.get(cls["id"], 0.0)
        classes.append(
            {
                "class_id": cls["id"],
                "key": cls["key"],
                "label": cls["label"],
                "color": cls["color"],
                "min": cls["min"],
                "max": cls["max"],
                "area_ha": round(area, 2),
                "percentage": round(area / valid_area * 100, 2) if valid_area else 0.0,
            }
        )

    d = info.get("dnbr") or {}
    _r = lambda v: round(float(v), 4) if v is not None else None

    return {
        "classes": classes,
        "roi_area_ha": round(roi_area, 2),
        "valid_area_ha": round(valid_area, 2),
        "masked_area_ha": round(max(roi_area - valid_area, 0.0), 2),
        "burned_area_ha": round(burned_area, 2),
        "burned_percentage": round(burned_area / valid_area * 100, 2) if valid_area else 0.0,
        "dnbr_mean": _r(d.get("dNBR_mean")),
        "dnbr_min": _r(d.get("dNBR_min")),
        "dnbr_max": _r(d.get("dNBR_max")),
        "dnbr_std": _r(d.get("dNBR_stdDev")),
    }


def run_dnbr_analysis(req: AnalyzeRequest) -> dict:
    """Jalankan pipeline lengkap dNBR Sentinel-2 via Google Earth Engine."""
    ensure_initialized()
    settings = get_settings()
    max_cloud = req.max_cloud_percentage if req.max_cloud_percentage is not None else settings.max_cloud_percentage

    geom = (
        ee.Geometry(req.roi_geojson)
        if req.roi_geojson
        else ee.Geometry.Rectangle([req.min_lon, req.min_lat, req.max_lon, req.max_lat], None, False)
    )

    pre_col = get_s2_collection(geom, req.pre_fire_start, req.pre_fire_end, max_cloud)
    post_col = get_s2_collection(geom, req.post_fire_start, req.post_fire_end, max_cloud)

    counts = ee.Dictionary({"pre": pre_col.size(), "post": post_col.size()}).getInfo()
    if counts["pre"] == 0 or counts["post"] == 0:
        raise NoImageryError(
            f"Citra Sentinel-2 tidak ditemukan (pre={counts['pre']}, post={counts['post']}) "
            f"dengan awan < {max_cloud}%. Perlebar rentang tanggal atau naikkan batas awan."
        )

    # Komposit median & clipping ke ROI
    pre = pre_col.median().clip(geom)
    post = post_col.median().clip(geom)

    # Inti PCD: hitung dNBR & klasifikasi 7 kelas
    dnbr = compute_dnbr(pre, post)
    severity = classify_severity(dnbr)

    stats = compute_statistics(dnbr, severity, geom, settings.analysis_scale)
    layers = {
        "rgb_pre": tile_url(pre, RGB_VIS),
        "rgb_post": tile_url(post, RGB_VIS),
        "dnbr": tile_url(dnbr, DNBR_VIS),
        "severity": tile_url(severity, SEVERITY_VIS),
    }

    return {
        "request": req,
        "image_count": counts,
        "layers": layers,
        "statistics": stats,
        "scale_m": settings.analysis_scale,
        "generated_at": datetime.now(timezone.utc),
    }


__all__ = [
    "GEENotInitializedError",
    "NoImageryError",
    "SEVERITY_BY_ID",
    "ee_status",
    "ensure_initialized",
    "initialize_ee",
    "run_dnbr_analysis",
]
