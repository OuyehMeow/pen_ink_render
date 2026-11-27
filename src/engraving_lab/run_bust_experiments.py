#!/usr/bin/env python3
"""
Run high-detail engraving & cross-hatching vector experiments on an input image
(defaulting to the external DATA_ROOT plaster bust subject) and build comparison sheets.

Follows "Method in the Cloud, Data at Local":
- Source code lives in the Git repo.
- Input subjects, SVGs, and rendered PNGs live strictly under DATA_ROOT.
"""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

PRESETS = [
    ("01_baseline_3band_tonal", "1. Baseline 3-Band Tonal (Coarse 1.65mm)"),
    ("02_fine_7level_tonal_band", "2. Fine 7-Level Octave Tonal Band (0.56mm)"),
    ("03_fine_wavy_banknote", "3. Fine 7-Level Wavy Screen (No Swell, 0.56mm)"),
    ("04_fine_wavy_relief_feathered", "4. Relief-Bent Wavy + Feathered Highlights (0.54mm)"),
]


def load_font(size: int):
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if os.path.exists(candidate):
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def make_comparison_grid(panels, out_path: Path, cols: int = 2, pad: int = 28, header_h: int = 56):
    pw, ph = panels[0][1].size
    rows = (len(panels) + cols - 1) // cols
    canvas_w = cols * pw + (cols + 1) * pad
    canvas_h = rows * (ph + header_h) + (rows + 1) * pad
    canvas = Image.new("RGB", (canvas_w, canvas_h), (28, 28, 30))
    draw = ImageDraw.Draw(canvas)
    font = load_font(22)

    for idx, (label, img) in enumerate(panels):
        r, c = divmod(idx, cols)
        x = pad + c * (pw + pad)
        y = pad + r * (ph + header_h + pad)
        draw.text((x + 4, y + 14), label, fill=(242, 238, 230), font=font)
        canvas.paste(img, (x, y + header_h))

    canvas.save(out_path, quality=95)


def main():
    parser = argparse.ArgumentParser(description="Run high-detail SVG engraving experiments")
    parser.add_argument(
        "--input",
        default=os.environ.get(
            "ENGRAVING_INPUT",
            "/home/antigravity/pen_ink_references/subjects/apollo_plaster_bust.jpg",
        ),
        help="Input reference image path (outside Git repo)",
    )
    parser.add_argument(
        "--out-dir",
        default=os.environ.get(
            "ENGRAVING_OUT_DIR",
            "/home/antigravity/pen_ink_references/outputs/bust_study",
        ),
        help="Output directory for SVGs and preview PNGs (outside Git repo)",
    )
    parser.add_argument("--preview-width", type=int, default=1200, help="Rendered preview width in px")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    src_img = Image.open(args.input).convert("L")
    w, h = src_img.size
    out_w = args.preview_width
    out_h = int(round(out_w * (h / w)))

    engine_js = Path(__file__).parent / "engraving_engine.mjs"
    all_stats = []
    full_panels = []
    zoom_panels = []

    # Prepare original grayscale resized for zoom comparison
    src_resized = src_img.convert("RGB").resize((out_w, out_h), Image.Resampling.LANCZOS)
    # Face/eye/curl detail crop box (normalized coords tuned to Apollo bust portrait)
    crop_box = (
        int(out_w * 0.19),
        int(out_h * 0.16),
        int(out_w * 0.71),
        int(out_h * 0.55),
    )
    zoom_size = (840, 630)
    zoom_panels.append(("0. Original Plaster Bust (Face/Curl Crop)", src_resized.crop(crop_box).resize(zoom_size, Image.Resampling.LANCZOS)))

    with tempfile.NamedTemporaryFile(suffix=".gray", delete=False) as tf:
        raw_gray_path = tf.name
        tf.write(src_img.tobytes())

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
                ]
                res = subprocess.run(cmd, check=True, capture_output=True, text=True)
                stats = json.loads(res.stdout.strip())
                all_stats.append(stats)
                print(f"[OK] {preset_id}: {stats}")

                with open(out_rgb_path, "rb") as f:
                    rgb_bytes = f.read()
                preview_img = Image.frombytes("RGB", (out_w, out_h), rgb_bytes)
                preview_img.save(out_png)

                full_panels.append((f"{title}  [{stats['totalPaths']} paths]", preview_img.resize((840, int(840 * out_h / out_w)), Image.Resampling.LANCZOS)))
                zoom_panels.append((title, preview_img.crop(crop_box).resize(zoom_size, Image.Resampling.LANCZOS)))
            finally:
                if os.path.exists(out_rgb_path):
                    os.unlink(out_rgb_path)
    finally:
        if os.path.exists(raw_gray_path):
            os.unlink(raw_gray_path)

    # Save 2x2 full comparison sheet
    make_comparison_grid(full_panels, out_dir / "comparison_full_2x2.png", cols=2)
    # Save face/eye/curl detail zoom comparison (orig + 4 presets -> 2 cols or 3+2 -> use 4 presets in 2x2 + separate strip)
    make_comparison_grid(zoom_panels[1:], out_dir / "comparison_face_zoom_2x2.png", cols=2)

    with open(out_dir / "experiment_stats.json", "w", encoding="utf-8") as f:
        json.dump(all_stats, f, indent=2)
    print(f"Saved outputs to {out_dir}")


if __name__ == "__main__":
    main()
