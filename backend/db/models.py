"""Model tabel riwayat analisis dNBR Rimbara."""
from datetime import date, datetime, timezone
from uuid import uuid4

from sqlalchemy import Boolean, Date, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from db.database import Base


class AnalysisRecord(Base):
    __tablename__ = "analyses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    min_lat: Mapped[float] = mapped_column(Float, nullable=False)
    min_lon: Mapped[float] = mapped_column(Float, nullable=False)
    max_lat: Mapped[float] = mapped_column(Float, nullable=False)
    max_lon: Mapped[float] = mapped_column(Float, nullable=False)
    has_custom_polygon: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    pre_fire_start: Mapped[date] = mapped_column(Date, nullable=False)
    pre_fire_end: Mapped[date] = mapped_column(Date, nullable=False)
    post_fire_start: Mapped[date] = mapped_column(Date, nullable=False)
    post_fire_end: Mapped[date] = mapped_column(Date, nullable=False)
    max_cloud_percentage: Mapped[float | None] = mapped_column(Float, nullable=True)

    roi_area_ha: Mapped[float] = mapped_column(Float, nullable=False)
    valid_area_ha: Mapped[float] = mapped_column(Float, nullable=False)
    burned_area_ha: Mapped[float] = mapped_column(Float, nullable=False)
    burned_percentage: Mapped[float] = mapped_column(Float, nullable=False)
    dnbr_mean: Mapped[float | None] = mapped_column(Float, nullable=True)

    image_count_pre: Mapped[int] = mapped_column(Integer, nullable=False)
    image_count_post: Mapped[int] = mapped_column(Integer, nullable=False)

    result_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True
    )
