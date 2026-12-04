"""=============================================================================
MAIN BACKEND API — RIMBARA (FastAPI)
=============================================================================
Menjalankan endpoint inti analisis Karhutla dNBR (`POST /api/v1/analyze-dnbr`).
Algoritma PCD dipisahkan di `pcd_dnbr.py`; rute pendukung di `routers/extra_routes.py`.
============================================================================="""
import logging
from contextlib import asynccontextmanager
from uuid import uuid4

import ee
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from core.config import get_settings
from db.database import get_db, init_db
from db.models import AnalysisRecord
from models.schemas import AnalyzeRequest, AnalyzeResponse
from routers.extra_routes import router as extra_router
from services import demo_service, geo_utils
from services.gee_service import (
    GEENotInitializedError,
    NoImageryError,
    ee_status,
    initialize_ee,
    run_dnbr_analysis,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    initialize_ee()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="API analisis dNBR (Difference Normalized Burn Ratio) Sentinel-2 via Google Earth Engine.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Daftarkan endpoint pendukung (riwayat, upload ROI, geocode, ekspor PDF/CSV/GeoJSON)
app.include_router(extra_router)


@app.get("/api/v1/health", tags=["system"])
def health():
    return {"status": "ok", "version": settings.app_version, "earth_engine": ee_status()}


@app.post("/api/v1/analyze-dnbr", response_model=AnalyzeResponse, tags=["analysis"])
def analyze_dnbr(req: AnalyzeRequest, db: Session = Depends(get_db)):
    """Endpoint utama: validasi ROI -> proses dNBR Sentinel-2 -> simpan riwayat."""
    bbox = (req.min_lon, req.min_lat, req.max_lon, req.max_lat)

    # 1. Validasi geospasial ROI
    if settings.restrict_to_indonesia and not geo_utils.bbox_within_indonesia(*bbox, req.roi_geojson):
        raise HTTPException(422, "ROI berada di luar wilayah Indonesia.")

    area = geo_utils.bbox_area_ha(*bbox, req.roi_geojson)
    if area > settings.max_roi_area_ha:
        raise HTTPException(422, f"Luas ROI {area:,.0f} ha melebihi batas {settings.max_roi_area_ha:,.0f} ha.")

    # 2. Jalankan algoritma dNBR (Google Earth Engine atau Mode Demo)
    if req.demo_mode:
        raw = demo_service.run_demo_analysis(req)
    else:
        try:
            raw = run_dnbr_analysis(req)
            raw["is_demo"] = False
        except GEENotInitializedError as exc:
            raise HTTPException(503, str(exc)) from exc
        except NoImageryError as exc:
            raise HTTPException(404, str(exc)) from exc
        except ee.EEException as exc:
            raise HTTPException(502, f"Earth Engine error: {exc}") from exc

    # 3. Simpan hasil ke database SQLite & kirim respons ke Frontend
    analysis_id = str(uuid4())
    label = (req.name or "").strip() or f"ROI ({req.min_lat:.2f}, {req.min_lon:.2f}) · {req.post_fire_start.year}"
    response = AnalyzeResponse(analysis_id=analysis_id, name=label, **raw)

    db.add(
        AnalysisRecord(
            id=analysis_id,
            name=label,
            is_demo=response.is_demo,
            min_lat=req.min_lat,
            min_lon=req.min_lon,
            max_lat=req.max_lat,
            max_lon=req.max_lon,
            has_custom_polygon=bool(req.roi_geojson),
            pre_fire_start=req.pre_fire_start,
            pre_fire_end=req.pre_fire_end,
            post_fire_start=req.post_fire_start,
            post_fire_end=req.post_fire_end,
            max_cloud_percentage=req.max_cloud_percentage,
            roi_area_ha=response.statistics.roi_area_ha,
            valid_area_ha=response.statistics.valid_area_ha,
            burned_area_ha=response.statistics.burned_area_ha,
            burned_percentage=response.statistics.burned_percentage,
            dnbr_mean=response.statistics.dnbr_mean,
            image_count_pre=response.image_count.pre,
            image_count_post=response.image_count.post,
            result_json=response.model_dump_json(),
            created_at=response.generated_at,
        )
    )
    db.commit()
    return response
