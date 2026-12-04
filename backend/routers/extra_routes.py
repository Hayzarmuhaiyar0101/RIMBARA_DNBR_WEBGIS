"""Endpoint pendukung Rimbara (pencarian lokasi, upload ROI, riwayat, demo tile, ekspor)."""
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from core.config import get_settings
from core.severity import SEVERITY_CLASSES
from db.database import get_db
from db.models import AnalysisRecord
from models.schemas import AnalysisSummary, AnalyzeResponse, RoiUploadResponse
from services import demo_service, geo_utils, pdf_service

router = APIRouter(prefix="/api/v1")
settings = get_settings()
MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB


@router.get("/severity-classes", tags=["reference"])
def severity_classes():
    return SEVERITY_CLASSES


@router.get("/geocode", tags=["roi"])
def geocode_indonesia(q: str = Query(..., min_length=2, max_length=120)):
    """Cari lokasi mana saja di Indonesia (OpenStreetMap Nominatim)."""
    try:
        res = httpx.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": q, "countrycodes": "id", "format": "json", "limit": 6, "addressdetails": 0},
            headers={"User-Agent": "Rimbara-Karhutla-App/0.1 (local-dev)"},
            timeout=10.0,
        )
        res.raise_for_status()
        items = res.json()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"Gagal menghubungi layanan pencarian lokasi: {exc}") from exc

    results = []
    for item in items:
        lat, lon = float(item["lat"]), float(item["lon"])
        bb = item.get("boundingbox")
        if bb and len(bb) == 4:
            min_lat, max_lat, min_lon, max_lon = map(float, bb)
        else:
            min_lat, max_lat, min_lon, max_lon = lat - 0.12, lat + 0.12, lon - 0.12, lon + 0.12

        if max_lat - min_lat < 0.08:
            min_lat, max_lat = lat - 0.08, lat + 0.08
        if max_lon - min_lon < 0.08:
            min_lon, max_lon = lon - 0.08, lon + 0.08
        if max_lat - min_lat > 0.45:
            min_lat, max_lat = lat - 0.20, lat + 0.20
        if max_lon - min_lon > 0.45:
            min_lon, max_lon = lon - 0.20, lon + 0.20

        results.append(
            {
                "display_name": item.get("display_name", q),
                "short_name": item.get("name") or item.get("display_name", q).split(",")[0],
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "min_lat": round(min_lat, 5),
                "max_lat": round(max_lat, 5),
                "min_lon": round(min_lon, 5),
                "max_lon": round(max_lon, 5),
            }
        )
    return results


@router.post("/roi/upload", response_model=RoiUploadResponse, tags=["roi"])
async def upload_roi(file: UploadFile = File(...)):
    """Unggah file GeoJSON (.geojson/.json) atau Shapefile (.zip) sebagai poligon ROI."""
    content = await file.read()
    if not content:
        raise HTTPException(400, "File kosong.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Ukuran file melebihi batas 15 MB.")

    try:
        parsed = geo_utils.parse_roi_file(file.filename or "roi.geojson", content)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    if settings.restrict_to_indonesia and not geo_utils.bbox_within_indonesia(
        parsed["min_lon"], parsed["min_lat"], parsed["max_lon"], parsed["max_lat"], parsed["geojson"]
    ):
        raise HTTPException(422, "Poligon ROI berada di luar wilayah Indonesia.")

    if parsed["area_ha"] > settings.max_roi_area_ha:
        raise HTTPException(
            422,
            f"Luas poligon ROI {parsed['area_ha']:,.0f} ha melebihi batas {settings.max_roi_area_ha:,.0f} ha.",
        )
    return parsed


@router.get("/analyses", response_model=list[AnalysisSummary], tags=["history"])
def list_analyses(limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.scalars(select(AnalysisRecord).order_by(desc(AnalysisRecord.created_at)).limit(limit)).all()
    return [
        AnalysisSummary(
            id=r.id,
            name=r.name,
            is_demo=r.is_demo,
            has_custom_polygon=r.has_custom_polygon,
            min_lat=r.min_lat,
            min_lon=r.min_lon,
            max_lat=r.max_lat,
            max_lon=r.max_lon,
            pre_fire_start=r.pre_fire_start,
            pre_fire_end=r.pre_fire_end,
            post_fire_start=r.post_fire_start,
            post_fire_end=r.post_fire_end,
            roi_area_ha=r.roi_area_ha,
            burned_area_ha=r.burned_area_ha,
            burned_percentage=r.burned_percentage,
            dnbr_mean=r.dnbr_mean,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/analyses/{analysis_id}", response_model=AnalyzeResponse, tags=["history"])
def get_analysis(analysis_id: str, db: Session = Depends(get_db)):
    row = db.get(AnalysisRecord, analysis_id)
    if not row:
        raise HTTPException(404, "Riwayat analisis tidak ditemukan.")
    return AnalyzeResponse.model_validate_json(row.result_json)


@router.delete("/analyses/{analysis_id}", tags=["history"])
def delete_analysis(analysis_id: str, db: Session = Depends(get_db)):
    row = db.get(AnalysisRecord, analysis_id)
    if not row:
        raise HTTPException(404, "Riwayat analisis tidak ditemukan.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": analysis_id}


@router.get("/demo-tiles/{layer}/{z}/{x}/{y}.png", tags=["demo"])
def get_demo_tile(
    layer: Literal["rgb_pre", "rgb_post", "dnbr", "severity"],
    z: int,
    x: int,
    y: int,
    min_lon: float = Query(...),
    min_lat: float = Query(...),
    max_lon: float = Query(...),
    max_lat: float = Query(...),
    seed: int = Query(1),
):
    png = demo_service.render_demo_tile(layer, z, x, y, min_lon, min_lat, max_lon, max_lat, seed)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "public, max-age=3600"})


@router.post("/export", tags=["analysis"])
def export_result(result: AnalyzeResponse, fmt: Literal["csv", "geojson", "pdf"] = Query("csv")):
    stamp = result.generated_at.strftime("%Y%m%d_%H%M%S")
    if fmt == "csv":
        content, media, ext = geo_utils.export_csv(result), "text/csv", "csv"
    elif fmt == "geojson":
        content, media, ext = geo_utils.export_geojson(result), "application/geo+json", "geojson"
    else:
        content, media, ext = pdf_service.export_pdf(result), "application/pdf", "pdf"
    return Response(
        content=content,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="rimbara_dnbr_{stamp}.{ext}"'},
    )
