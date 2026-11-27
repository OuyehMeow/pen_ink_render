#!/usr/bin/env python3
"""
General-purpose 4-process Engraving & Cross-Hatching SVG generator for any input image.
Automatically crops white studio margins (optional), upscales cleanly for sub-pixel curve
precision, scales the subject to a target physical size in mm/inches, and produces 4 layered
plottable SVGs plus full & detail-zoom inspection previews.
"""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

PRESETS = [
    ("01_baseline_3band_tonal", "1. Baseline 3-Band Tonal"),
    ("02_fine_7level_tonal_band", "2. Fine 7-Level Octave Tonal Band"),
    ("03_fine_wavy_banknote", "3. Fine 7-Level Wavy Screen (No Swell)"),
    ("04_fine_wavy_relief_feathered", "4. Relief-Bent Wavy + Feathered Highlights"),
]


def load_font(size: int):
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if os.path.exists(candidate):
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def make_grid(panels, out_path: Path, cols: int = 2, pad: int = 24, header_h: int = 52):
    pw, ph = panels[0][1].size
    rows = (len(panels) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * pw + (cols + 1) * pad, rows * (ph + header_h) + (rows + 1) * pad), (28, 28, 30))
    draw = ImageDraw.Draw(canvas)
    font = load_font(20)
    for idx, (label, img) in enumerate(panels):
        r, c = divmod(idx, cols)
        x = pad + c * (pw + pad)
        y = pad + r * (ph + header_h + pad)
        draw.text((x + 4, y + 14), label, fill=(242, 238, 230), font=font)
        canvas.paste(img, (x, y + header_h))
    canvas.save(out_path, quality=95)


def auto_crop_subject(gray_img: Image.Image, bg_thresh: int = 225, pad_frac: float = 0.06):
    w, h = gray_img.size
    px = gray_img.load()
    x0, y0, x1, y1 = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            if px[x, y] < bg_thresh:
                if x < x0: x0 = x
                if x > x1: x1 = x
                if y < y0: y0 = y
                if y > y1: y1 = y
    if x1 <= x0 or y1 <= y0:
        return gray_img, (w, h), (0, 0, w, h)
    bw, bh = x1 - x0 + 1, y1 - y0 + 1
    pad_x = int(round(bw * pad_frac))
    pad_y = int(round(bh * pad_frac))
    cx0 = max(0, x0 - pad_x)
    cy0 = max(0, y0 - pad_y)
    cx1 = min(w, x1 + pad_x + 1)
    cy1 = min(h, y1 + pad_y + 1)
    return gray_img.crop((cx0, cy0, cx1, cy1)), (bw, bh), (cx0, cy0, cx1, cy1)


def main():
    parser = argparse.ArgumentParser(description="Generate 4 engraving SVGs at target physical size")
    parser.add_argument("--input", required=True, help="Input image path")
    parser.add_argument("--out-dir", required=True, help="Output directory (external DATA_ROOT)")
    parser.add_argument("--subject-width-mm", type=float, default=108.0, help="Target subject width in mm (~4.25 in)")
    parser.add_argument("--auto-crop", action="store_true", help="Auto-crop studio white margins around subject")
    parser.add_argument("--bg-thresh", type=int, default=225, help="Threshold for detecting non-white subject bounds")
    parser.add_argument("--white-point", type=float, default=0.91, help="Luminance clamped to pure white (cleans soft studio drop shadow)")
    parser.add_argument("--pitch-scale", type=float, default=0.66, help="Scale factor for physical pitch vs A4 baseline")
    parser.add_argument("--preview-width", type=int, default=1100, help="Preview PNG width in px")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_gray = Image.open(args.input).convert("L")
    if args.auto_crop:
        cropped, (subj_w_px, subj_h_px), crop_rect = auto_crop_subject(raw_gray, bg_thresh=args.bg_thresh, pad_frac=0.055)
        cw, ch = cropped.size
        # Compute canvas width in mm so the subject itself is exactly `subject_width_mm` wide
        canvas_width_mm = args.subject_width_mm * (cw / subj_w_px)
        subj_height_mm = args.subject_width_mm * (subj_h_px / subj_w_px)
        print(f"Auto-cropped {raw_gray.size} -> {cropped.size} (rect={crop_rect}); "
              f"Subject physical size: {args.subject_width_mm:.1f}mm x {subj_height_mm:.1f}mm "
              f"({args.subject_width_mm/25.4:.2f}\" x {subj_height_mm/25.4:.2f}\")")
    else:
        cropped = raw_gray
        canvas_width_mm = args.subject_width_mm

    # Smooth 2x Lanczos upscale if subject is under 900px wide for silky sub-pixel curve fidelity
    work_img = cropped
    if work_img.size[0] < 920:
        scale = 920 / work_img.size[0]
        work_img = work_img.resize((int(round(work_img.size[0] * scale)), int(round(work_img.size[1] * scale))), Image.Resampling.LANCZOS)

    w, h = work_img.size
    out_w = args.preview_width
    out_h = int(round(out_w * (h / w)))

    engine_js = Path(__file__).parent / "engraving_engine.mjs"
    extra_opts = {
        "widthMm": canvas_width_mm,
        "whitePoint": args.white_point,
        "blackPoint": 0.04,
        "pitchScale": args.pitch_scale,
        "usmAmount": 0.85,
        "gamma": 1.05,
    }

    # Detail zoom box: top-left ornate corner + shell crest + inner beaded molding
    zoom_box = (int(out_w * 0.03), int(out_h * 0.03), int(out_w * 0.56), int(out_h * 0.43))
    zoom_size = (840, 630)

    all_stats = []
    full_panels = []
    zoom_panels = []

    with tempfile.NamedTemporaryFile(suffix=".gray", delete=False) as tf:
        raw_gray_path = tf.name
        tf.write(work_img.tobytes())

    try:
        for preset_id, title in PRESETS:
            out_svg = out_dir / f"{preset_id}.svg"
            out_png = out_dir / f"{preset_id}.png"
            with tempfile.NamedTemporaryFile(suffix=".rgb", delete=False) as rf:
                out_rgb_path = rf.name
            try:
                cmd = [
                    "node",
                    str(engine_js),
                    raw_gray_path,
                    str(w),
                    str(h),
                    preset_id,
                    str(out_svg),
                    out_rgb_path,
                    str(out_w),
                    str(out_h),
                    json.dumps(extra_opts),
                ]
                res = subprocess.run(cmd, check=True, capture_output=True, text=True)
                stats = json.loads(res.stdout.strip())
                stats["svgBytes"] = out_svg.stat().st_size
                all_stats.append(stats)
                print(f"[OK] {preset_id}: {stats}")

                with open(out_rgb_path, "rb") as f:
                    rgb_bytes = f.read()
                preview_img = Image.frombytes("RGB", (out_w, out_h), rgb_bytes)
                preview_img.save(out_png)

                full_panels.append((
                    f"{title} ({stats['pitchMm']:.2f}mm, {stats['totalPaths']} paths)",
                    preview_img.resize((820, int(820 * out_h / out_w)), Image.Resampling.LANCZOS),
                ))
                zoom_panels.append((
                    f"{title} — Corner Filigree Zoom",
                    preview_img.crop(zoom_box).resize(zoom_size, Image.Resampling.LANCZOS),
                ))
            finally:
                if os.path.exists(out_rgb_path):
                    os.unlink(out_rgb_path)
    finally:
        if os.path.exists(raw_gray_path):
            os.unlink(raw_gray_path)

    make_grid(full_panels, out_dir / "comparison_full_2x2.png", cols=2)
    make_grid(zoom_panels, out_dir / "comparison_corner_zoom_2x2.png", cols=2)

    with open(out_dir / "experiment_stats.json", "w", encoding="utf-8") as f:
        json.dump(all_stats, f, indent=2)
    print(f"All 4 SVGs & previews saved to {out_dir}")


if __name__ == "__main__":
    main()
