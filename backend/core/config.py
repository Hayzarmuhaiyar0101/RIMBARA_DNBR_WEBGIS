"""Konfigurasi aplikasi Rimbara (dibaca dari environment / file .env)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Rimbara API"
    app_version: str = "0.1.0"

    # Google Earth Engine
    gee_project: str | None = None
    gee_service_account: str | None = None
    gee_private_key_path: str | None = None

    # Aplikasi
    database_url: str = "sqlite:///./rimbara.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_roi_area_ha: float = 500_000  # batas luas ROI agar komputasi GEE tidak timeout
    max_cloud_percentage: float = 60  # filter metadata CLOUDY_PIXEL_PERCENTAGE
    analysis_scale: int = 20  # meter; resolusi B12 (SWIR) Sentinel-2
    restrict_to_indonesia: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
