"""Klasifikasi tingkat keparahan kebakaran berbasis dNBR (USGS / Key & Benson, diadopsi KLHK).

Batas bawah inklusif, batas atas eksklusif:  min <= dNBR < max.
Kelas "Low Regrowth" (-0.250 s/d -0.100) disertakan agar tidak ada celah nilai.
"""

SEVERITY_CLASSES: list[dict] = [
    {"id": 1, "key": "high_regrowth", "label": "Pertumbuhan Kembali Tinggi", "min": None, "max": -0.250, "color": "#1a9850"},
    {"id": 2, "key": "low_regrowth", "label": "Pertumbuhan Kembali Rendah", "min": -0.250, "max": -0.100, "color": "#91cf60"},
    {"id": 3, "key": "unburned", "label": "Tidak Terbakar", "min": -0.100, "max": 0.100, "color": "#d9ef8b"},
    {"id": 4, "key": "low", "label": "Keparahan Rendah", "min": 0.100, "max": 0.270, "color": "#fee08b"},
    {"id": 5, "key": "moderate_low", "label": "Keparahan Sedang-Rendah", "min": 0.270, "max": 0.440, "color": "#fdae61"},
    {"id": 6, "key": "moderate_high", "label": "Keparahan Sedang-Tinggi", "min": 0.440, "max": 0.660, "color": "#f46d43"},
    {"id": 7, "key": "high", "label": "Keparahan Tinggi", "min": 0.660, "max": None, "color": "#a50026"},
]

# Kelas yang dihitung sebagai "area terbakar"
BURNED_CLASS_IDS = {4, 5, 6, 7}

SEVERITY_BY_ID = {c["id"]: c for c in SEVERITY_CLASSES}
