"""Utilitas geospasial (GeoPandas) untuk validasi ROI, unggah poligon, dan ekspor hasil."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

from models.schemas import AnalyzeResponse

# Bounding box kasar wilayah Indonesia (lon_min, lat_min, lon_max, lat_max)
INDONESIA_BBOX = (94.0, -11.5, 141.5, 6.5)
EQUAL_AREA_CRS = "EPSG:6933"  # WGS 84 / NSIDC EASE-Grid 2.0 Global (equal-area)


def _geom_from_bbox_or_geojson(
    min_lon: float, min_lat: float, max_lon: float, max_lat: float, roi_geojson: dict[str, Any] | None = None
):
    if roi_geojson:
        geom = shape(roi_geojson)
        if not geom.is_valid:
            geom = geom.buffer(0)
        return geom
    return box(min_lon, min_lat, max_lon, max_lat)


def bbox_area_ha(
    min_lon: float, min_lat: float, max_lon: float, max_lat: float, roi_geojson: dict[str, Any] | None = None
) -> float:
    """Luas ROI (bbox atau poligon kustom) dalam hektar menggunakan proyeksi equal-area."""
    geom = _geom_from_bbox_or_geojson(min_lon, min_lat, max_lon, max_lat, roi_geojson)
    gdf = gpd.GeoDataFrame(geometry=[geom], crs="EPSG:4326")
    return float(gdf.to_crs(EQUAL_AREA_CRS).area.iloc[0] / 10_000)


def bbox_within_indonesia(
    min_lon: float, min_lat: float, max_lon: float, max_lat: float, roi_geojson: dict[str, Any] | None = None
) -> bool:
    geom = _geom_from_bbox_or_geojson(min_lon, min_lat, max_lon, max_lat, roi_geojson)
    return box(*INDONESIA_BBOX).intersects(geom)


def parse_roi_file(filename: str, content: bytes) -> dict[str, Any]:
    """Baca file GeoJSON (.geojson/.json) atau Shapefile (.zip) menjadi satu geometri EPSG:4326."""
    suffix = Path(filename).suffix.lower()
    if suffix not in {".geojson", ".json", ".zip"}:
        raise ValueError("Format file tidak didukung. Gunakan .geojson, .json, atau .zip (Shapefile).")

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        read_target = f"zip://{tmp_path}" if suffix == ".zip" else tmp_path
        gdf = gpd.read_file(read_target)
    except Exception as exc:
        raise ValueError(f"Gagal membaca file spasial: {exc}") from exc
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

    if gdf.empty:
        raise ValueError("File spasial tidak berisi fitur geometri.")

    # Pastikan CRS WGS84
    if gdf.crs is None:
        gdf = gdf.set_crs("EPSG:4326")
    elif gdf.crs.to_epsg() != 4326:
        gdf = gdf.to_crs("EPSG:4326")

    # Ambil hanya poligon / multipoligon
    polygons = gdf[gdf.geometry.notnull() & gdf.geometry.geom_type.isin(["Polygon", "MultiPolygon"])]
    if polygons.empty:
        raise ValueError("File harus berisi geometri Polygon atau MultiPolygon.")

    merged = unary_union(polygons.geometry.tolist())
    if not merged.is_valid:
        merged = merged.buffer(0)
    if merged.is_empty:
        raise ValueError("Geometri poligon kosong setelah validasi.")

    # Sederhanakan sedikit bila vertex sangat banyak agar payload ringan
    if hasattr(merged, "simplify"):
        merged = merged.simplify(0.0001, preserve_topology=True)

    min_lon, min_lat, max_lon, max_lat = merged.bounds
    area_ha = float(gpd.GeoDataFrame(geometry=[merged], crs="EPSG:4326").to_crs(EQUAL_AREA_CRS).area.iloc[0] / 10_000)

    return {
        "name": Path(filename).stem,
        "min_lat": round(float(min_lat), 6),
        "min_lon": round(float(min_lon), 6),
        "max_lat": round(float(max_lat), 6),
        "max_lon": round(float(max_lon), 6),
        "area_ha": round(area_ha, 2),
        "feature_count": int(len(polygons)),
        "geojson": mapping(merged),
    }


def stats_dataframe(result: AnalyzeResponse) -> pd.DataFrame:
    df = pd.DataFrame([c.model_dump() for c in result.statistics.classes])
    df = df.rename(columns={"min": "dnbr_min", "max": "dnbr_max"})
    return df[["class_id", "key", "label", "dnbr_min", "dnbr_max", "area_ha", "percentage", "color"]]


def export_csv(result: AnalyzeResponse) -> str:
    return stats_dataframe(result).to_csv(index=False)


def export_geojson(result: AnalyzeResponse) -> str:
    """GeoJSON berisi poligon ROI dengan atribut statistik per kelas keparahan."""
    req = result.request
    s = result.statistics
    geom = _geom_from_bbox_or_geojson(req.min_lon, req.min_lat, req.max_lon, req.max_lat, req.roi_geojson)
    props: dict = {
        "name": result.name or "Rimbara ROI",
        "is_demo": result.is_demo,
        "pre_fire_start": req.pre_fire_start.isoformat(),
        "pre_fire_end": req.pre_fire_end.isoformat(),
        "post_fire_start": req.post_fire_start.isoformat(),
        "post_fire_end": req.post_fire_end.isoformat(),
        "roi_area_ha": s.roi_area_ha,
        "valid_area_ha": s.valid_area_ha,
        "burned_area_ha": s.burned_area_ha,
        "burned_pct": s.burned_percentage,
        "dnbr_mean": s.dnbr_mean,
        "generated_at": result.generated_at.isoformat(),
    }
    for c in s.classes:
        props[f"ha_{c.key}"] = c.area_ha
    gdf = gpd.GeoDataFrame([props], geometry=[geom], crs="EPSG:4326")
    return gdf.to_json(indent=2)
