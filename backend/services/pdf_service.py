"""Pembuat laporan PDF hasil analisis Karhutla dNBR (ReportLab)."""
from __future__ import annotations

import io

from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from core.severity import SEVERITY_CLASSES
from models.schemas import AnalyzeResponse

_LABEL_BY_KEY = {c["key"]: c["label"] for c in SEVERITY_CLASSES}


def _fmt_ha(v: float) -> str:
    return f"{v:,.2f} ha"


def _fmt_range(lo: float | None, hi: float | None) -> str:
    if lo is None and hi is not None:
        return f"< {hi:.3f}"
    if lo is not None and hi is None:
        return f">= {lo:.3f}"
    return f"{lo:.3f} s/d {hi:.3f}"


def export_pdf(result: AnalyzeResponse) -> bytes:
    """Bangun laporan PDF ringkas & terstruktur dari AnalyzeResponse."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=1.6 * cm,
        bottomMargin=1.6 * cm,
        title="Laporan Analisis Karhutla dNBR - Rimbara",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "RimbaraTitle", parent=styles["Heading1"], fontSize=16, textColor=colors.HexColor("#0f172a"), spaceAfter=4
    )
    subtitle_style = ParagraphStyle(
        "RimbaraSub", parent=styles["Normal"], fontSize=9.5, textColor=colors.HexColor("#475569"), spaceAfter=12
    )
    h2_style = ParagraphStyle(
        "RimbaraH2", parent=styles["Heading2"], fontSize=11.5, textColor=colors.HexColor("#1e293b"), spaceBefore=12, spaceAfter=6
    )
    note_style = ParagraphStyle(
        "RimbaraNote", parent=styles["Normal"], fontSize=8.5, textColor=colors.HexColor("#64748b"), leading=12
    )

    req = result.request
    s = result.statistics
    mode_tag = " [MODE DEMO / SIMULASI]" if result.is_demo else " [Sentinel-2 L2A · Google Earth Engine]"

    story = [
        Paragraph(f"LAPORAN ANALISIS KEPARAHAN KARHUTLA (dNBR) — RIMBARA", title_style),
        Paragraph(
            f"Lokasi: <b>{result.name or 'ROI Kustom'}</b>{mode_tag}<br/>"
            f"Dibuat: {result.generated_at.strftime('%Y-%m-%d %H:%M UTC')} · Resolusi: {result.scale_m} m",
            subtitle_style,
        ),
    ]

    # 1. Metadata & Ringkasan KPI
    story.append(Paragraph("1. Parameter & Ringkasan Hasil", h2_style))
    meta_data = [
        ["Koordinat ROI (BBox)", f"Lat {req.min_lat:.4f}..{req.max_lat:.4f} | Lon {req.min_lon:.4f}..{req.max_lon:.4f}"],
        ["Periode Pre-fire", f"{req.pre_fire_start} s/d {req.pre_fire_end} ({result.image_count.pre} scene)"],
        ["Periode Post-fire", f"{req.post_fire_start} s/d {req.post_fire_end} ({result.image_count.post} scene)"],
        ["Luas Total ROI", _fmt_ha(s.roi_area_ha)],
        ["Area Valid (Bebas Awan/Air)", f"{_fmt_ha(s.valid_area_ha)} (Ter-mask: {_fmt_ha(s.masked_area_ha)})"],
        ["Estimasi Area Terbakar", f"{_fmt_ha(s.burned_area_ha)} ({s.burned_percentage:.2f}% dari area valid)"],
        [
            "Statistik dNBR",
            f"Mean: {s.dnbr_mean if s.dnbr_mean is not None else '-'} | "
            f"Min: {s.dnbr_min if s.dnbr_min is not None else '-'} | "
            f"Max: {s.dnbr_max if s.dnbr_max is not None else '-'} | "
            f"Std: {s.dnbr_std if s.dnbr_std is not None else '-'}",
        ],
    ]
    meta_table = Table(meta_data, colWidths=[5.5 * cm, 11.9 * cm])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#0f172a")),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("PADDING", (0, 0), (-1, -1), 6),
                ("BACKGROUND", (1, 5), (1, 5), colors.HexColor("#fff7ed")),
                ("FONTNAME", (1, 5), (1, 5), "Helvetica-Bold"),
            ]
        )
    )
    story.append(meta_table)

    # 2. Tabel Klasifikasi Keparahan
    story.append(Paragraph("2. Distribusi Luas per Tingkat Keparahan (Standar USGS / KLHK)", h2_style))
    sev_rows = [["Warna", "Kelas Keparahan", "Rentang dNBR", "Luas (Ha)", "Persentase (%)"]]
    for c in s.classes:
        label = _LABEL_BY_KEY.get(c.key, c.label)
        sev_rows.append(["", label, _fmt_range(c.min, c.max), f"{c.area_ha:,.2f}", f"{c.percentage:.2f}%"])

    sev_table = Table(sev_rows, colWidths=[1.4 * cm, 5.4 * cm, 3.8 * cm, 3.6 * cm, 3.2 * cm])
    sev_style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("PADDING", (0, 0), (-1, -1), 5.5),
    ]
    for idx, c in enumerate(s.classes, start=1):
        sev_style.append(("BACKGROUND", (0, idx), (0, idx), colors.HexColor(c.color)))
    sev_table.setStyle(TableStyle(sev_style))
    story.append(sev_table)

    # 3. Grafik Batang Horizontal
    story.append(Paragraph("3. Grafik Perbandingan Luas per Kelas (Ha)", h2_style))
    drawing = Drawing(490, 175)
    chart = HorizontalBarChart()
    chart.x = 125
    chart.y = 20
    chart.height = 140
    chart.width = 345
    values = [c.area_ha for c in reversed(s.classes)]
    labels = [_LABEL_BY_KEY.get(c.key, c.label) for c in reversed(s.classes)]
    chart.data = [values]
    chart.categoryAxis.categoryNames = labels
    chart.categoryAxis.labels.fontSize = 8
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(max(values) * 1.15, 1.0)
    chart.valueAxis.labels.fontSize = 8
    for i, c in enumerate(reversed(s.classes)):
        chart.bars[(0, i)].fillColor = colors.HexColor(c.color)
        chart.bars[(0, i)].strokeColor = colors.HexColor("#334155")
        chart.bars[(0, i)].strokeWidth = 0.4
    drawing.add(chart)
    story.append(drawing)
    story.append(Spacer(1, 8))

    # 4. Catatan Metodologi
    story.append(
        Paragraph(
            "<b>Metodologi:</b> Citra Sentinel-2 Level-2A (COPERNICUS/S2_SR_HARMONIZED) dengan cloud masking SCL & QA60. "
            "NBR = (B8 − B12) / (B8 + B12); dNBR = NBR_pre − NBR_post. Area terbakar mencakup kelas Low, Moderate-Low, "
            "Moderate-High, dan High Severity (dNBR >= 0.100).",
            note_style,
        )
    )

    doc.build(story)
    return buf.getvalue()
