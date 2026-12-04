"""=============================================================================
INTI ALGORITMA PENGOLAHAN CITRA DIGITAL (PCD) — RIMBARA
=============================================================================
5 Tahap Pengolahan Citra Sentinel-2 Level-2A untuk Analisis Keparahan Karhutla:
  1. Pra-pemrosesan & Cloud Masking (SCL + QA60 Bitwise + Normalisasi 0..1)
  2. Komposit Median Temporal & Pemotongan ROI (Cropping / Clip)
  3. Perhitungan Indeks NBR  = (B8 - B12) / (B8 + B12)
  4. Deteksi Perubahan dNBR  = NBR_pre - NBR_post
  5. Segmentasi Multi-Thresholding (7 Kelas Keparahan Standar USGS / KLHK)
============================================================================="""
from __future__ import annotations

from datetime import date, timedelta

import ee

from core.severity import SEVERITY_CLASSES

S2_COLLECTION = "COPERNICUS/S2_SR_HARMONIZED"
ANALYSIS_BANDS = ["B2", "B3", "B4", "B8", "B12"]

# Kelas SCL yang dibuang (noise): 1 saturated, 3 bayangan awan, 6 air,
# 8 awan sedang, 9 awan tebal, 10 cirrus, 11 salju/es.
SCL_MASKED_CLASSES = [1, 3, 6, 8, 9, 10, 11]


# --------------------------------------------------------------------------- #
# TAHAP 1: Pra-pemrosesan (Cloud Masking & Normalisasi Reflektansi)
# --------------------------------------------------------------------------- #
def mask_s2_clouds(image: ee.Image) -> ee.Image:
    """Buang piksel awan/air (SCL + QA60 bitwise) dan normalisasi piksel ke 0..1."""
    scl = image.select("SCL")
    scl_mask = scl.remap(SCL_MASKED_CLASSES, [0] * len(SCL_MASKED_CLASSES), 1).eq(1)

    qa = image.select("QA60")
    qa_mask = qa.bitwiseAnd(1 << 10).eq(0).And(qa.bitwiseAnd(1 << 11).eq(0))

    normalized = image.select(ANALYSIS_BANDS).divide(10_000)
    return ee.Image(normalized.updateMask(scl_mask.And(qa_mask)).copyProperties(image, ["system:time_start"]))


# --------------------------------------------------------------------------- #
# TAHAP 2: Akuisisi & Filter Koleksi Sentinel-2 (untuk Komposit Median)
# --------------------------------------------------------------------------- #
def get_s2_collection(geom: ee.Geometry, start: date, end: date, max_cloud: float) -> ee.ImageCollection:
    """Ambil koleksi Sentinel-2 L2A sesuai ROI, rentang tanggal, dan batas awan."""
    end_exclusive = end + timedelta(days=1)
    return (
        ee.ImageCollection(S2_COLLECTION)
        .filterBounds(geom)
        .filterDate(start.isoformat(), end_exclusive.isoformat())
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", max_cloud))
        .map(mask_s2_clouds)
    )


# --------------------------------------------------------------------------- #
# TAHAP 3: Ekstraksi Fitur — Normalized Burn Ratio (NBR)
# --------------------------------------------------------------------------- #
def compute_nbr(image: ee.Image) -> ee.Image:
    """NBR = (B8 [NIR] - B12 [SWIR]) / (B8 [NIR] + B12 [SWIR])."""
    return image.normalizedDifference(["B8", "B12"]).rename("NBR")


# --------------------------------------------------------------------------- #
# TAHAP 4: Image Differencing — Difference NBR (dNBR)
# --------------------------------------------------------------------------- #
def compute_dnbr(pre_image: ee.Image, post_image: ee.Image) -> ee.Image:
    """dNBR = NBR_pre - NBR_post (semakin besar nilai positif, semakin parah)."""
    return compute_nbr(pre_image).subtract(compute_nbr(post_image)).rename("dNBR")


# --------------------------------------------------------------------------- #
# TAHAP 5: Segmentasi Citra — Multi-Level Thresholding (7 Kelas USGS / KLHK)
# --------------------------------------------------------------------------- #
def classify_severity(dnbr: ee.Image) -> ee.Image:
    """Kelompokkan nilai piksel dNBR menjadi kelas 1..7 sesuai standar USGS/KLHK."""
    classified = ee.Image(0)
    for cls in SEVERITY_CLASSES:
        cond = ee.Image(1)
        if cls["min"] is not None:
            cond = cond.And(dnbr.gte(cls["min"]))
        if cls["max"] is not None:
            cond = cond.And(dnbr.lt(cls["max"]))
        classified = classified.where(cond, cls["id"])
    return classified.updateMask(dnbr.mask()).rename("severity").toByte()
