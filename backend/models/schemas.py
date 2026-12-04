"""Skema request/response API Rimbara."""
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, Field, model_validator


class AnalyzeRequest(BaseModel):
    min_lat: float = Field(..., ge=-90, le=90, examples=[-3.50])
    min_lon: float = Field(..., ge=-180, le=180, examples=[105.20])
    max_lat: float = Field(..., ge=-90, le=90, examples=[-3.20])
    max_lon: float = Field(..., ge=-180, le=180, examples=[105.60])
    pre_fire_start: date = Field(..., examples=["2019-06-01"])
    pre_fire_end: date = Field(..., examples=["2019-07-31"])
    post_fire_start: date = Field(..., examples=["2019-10-15"])
    post_fire_end: date = Field(..., examples=["2019-11-30"])
    max_cloud_percentage: float | None = Field(
        None, ge=0, le=100, description="Override filter CLOUDY_PIXEL_PERCENTAGE (opsional)"
    )
    name: str | None = Field(None, max_length=200, description="Nama/label lokasi analisis (opsional)")
    demo_mode: bool = Field(False, description="Jalankan simulasi dNBR tanpa koneksi Google Earth Engine")
    roi_geojson: dict[str, Any] | None = Field(
        None, description="Geometri GeoJSON (Polygon/MultiPolygon) hasil unggah ROI kustom (opsional)"
    )

    @model_validator(mode="after")
    def _validate(self) -> "AnalyzeRequest":
        if self.min_lat >= self.max_lat:
            raise ValueError("min_lat harus lebih kecil dari max_lat")
        if self.min_lon >= self.max_lon:
            raise ValueError("min_lon harus lebih kecil dari max_lon")
        if self.pre_fire_start > self.pre_fire_end:
            raise ValueError("pre_fire_start harus <= pre_fire_end")
        if self.post_fire_start > self.post_fire_end:
            raise ValueError("post_fire_start harus <= post_fire_end")
        if self.pre_fire_end > self.post_fire_start:
            raise ValueError("Periode pre-fire harus berakhir sebelum periode post-fire dimulai")
        if self.post_fire_end > date.today():
            raise ValueError("post_fire_end tidak boleh di masa depan")
        return self


class SeverityClassStat(BaseModel):
    class_id: int
    key: str
    label: str
    color: str
    min: float | None
    max: float | None
    area_ha: float
    percentage: float


class AnalysisStatistics(BaseModel):
    classes: list[SeverityClassStat]
    roi_area_ha: float
    valid_area_ha: float
    masked_area_ha: float
    burned_area_ha: float
    burned_percentage: float
    dnbr_mean: float | None
    dnbr_min: float | None
    dnbr_max: float | None
    dnbr_std: float | None


class MapLayers(BaseModel):
    rgb_pre: str
    rgb_post: str
    dnbr: str
    severity: str


class ImageCount(BaseModel):
    pre: int
    post: int


class AnalyzeResponse(BaseModel):
    analysis_id: str | None = None
    name: str | None = None
    is_demo: bool = False
    request: AnalyzeRequest
    image_count: ImageCount
    layers: MapLayers
    statistics: AnalysisStatistics
    scale_m: int
    generated_at: datetime


class AnalysisSummary(BaseModel):
    id: str
    name: str
    is_demo: bool
    has_custom_polygon: bool
    min_lat: float
    min_lon: float
    max_lat: float
    max_lon: float
    pre_fire_start: date
    pre_fire_end: date
    post_fire_start: date
    post_fire_end: date
    roi_area_ha: float
    burned_area_ha: float
    burned_percentage: float
    dnbr_mean: float | None
    created_at: datetime


class RoiUploadResponse(BaseModel):
    name: str
    min_lat: float
    min_lon: float
    max_lat: float
    max_lon: float
    area_ha: float
    feature_count: int
    geojson: dict[str, Any]
