#!/usr/bin/env python3
"""
Run CMYK 4-plate color separation engraving experiments on a full-color test subject,
export combined + per-channel SVGs to external DATA_ROOT, and assemble comparison sheets.
"""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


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


def crop_outer_white(rgb_img: Image.Image, thresh: int = 236, pad_frac: float = 0.04):
    gray = rgb_img.convert("L")
    w, h = gray.size
    px = gray.load()
    x0, y0, x1, y1 = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            if px[x, y] < thresh:
                if x < x0: x0 = x
                if x > x1: x1 = x
                if y < y0: y0 = y
                if y > y1: y1 = y
    if x1 <= x0 or y1 <= y0:
        return rgb_img
    bw, bh = x1 - x0 + 1, y1 - y0 + 1
    px_pad, py_pad = int(bw * pad_frac), int(bh * pad_frac)
    return rgb_img.crop((max(0, x0 - px_pad), max(0, y0 - py_pad), min(w, x1 + px_pad), min(h, y1 + py_pad)))


def main():
    parser = argparse.ArgumentParser(description="Run CMYK color-separation engraving experiments")
    parser.add_argument("--input", required=True, help="Full-color input image")
    parser.add_argument("--out-dir", required=True, help="External output directory (outside Git)")
    parser.add_argument("--subject-width-mm", type=float, default=110.0)
    parser.add_argument("--preview-width", type=int, default=1000)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    src = Image.open(args.input).convert("RGB")
    cropped = crop_outer_white(src, thresh=232, pad_frac=0.03)
    # Work at crisp ~760px width for sub-pixel curve fidelity
    target_w = 760
    target_h = int(round(target_w * (cropped.size[1] / cropped.size[0])))
    work = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)

    out_w = args.preview_width
    out_h = int(round(out_w * (target_h / target_w)))

    experiments = [
        (
            "01_cmyk_rosette_wavy",
            "1. CMYK Rosette Wavy (0/15/75/45°, GCR 0.85)",
            {
                "preset": "03_fine_wavy_banknote",
                "cmykMode": "rosette_dedicated",
                "subjectWidthMm": args.subject_width_mm,
                "marginMm": 6.0,
                "pitchMm": 0.42,
                "nibMm": 0.22,
                "waveAmpMm": 0.70,
                "gcr": 0.85,
                "kStart": 0.05,
                "whitePoint": 0.90,
                "usmAmount": 0.65,
                "minStrokeMm": 0.25,
                "exportPerChannel": True,
            },
        ),
        (
            "02_cmyk_rosette_tonal",
            "2. CMYK Rosette Straight Tonal (0/15/75/45°, GCR 0.85)",
            {
                "preset": "02_fine_7level_tonal_band",
                "cmykMode": "rosette_dedicated",
                "subjectWidthMm": args.subject_width_mm,
                "marginMm": 6.0,
                "pitchMm": 0.42,
                "nibMm": 0.22,
                "waveAmpMm": 0.0,
                "gcr": 0.85,
                "kStart": 0.05,
                "whitePoint": 0.90,
                "usmAmount": 0.65,
                "minStrokeMm": 0.25,
                "exportPerChannel": False,
            },
        ),
        (
            "03_cmyk_full_crosshatch",
            "3. Full Cross-Hatch per Channel (GCR 0.85, 0.55mm)",
            {
                "preset": "03_fine_wavy_banknote",
                "cmykMode": "full_crosshatch",
                "subjectWidthMm": args.subject_width_mm,
                "marginMm": 6.0,
                "pitchMm": 0.42,
                "nibMm": 0.22,
                "waveAmpMm": 0.70,
                "gcr": 0.85,
                "kStart": 0.05,
                "whitePoint": 0.90,
                "usmAmount": 0.65,
                "minStrokeMm": 0.25,
                "exportPerChannel": False,
            },
        ),
        (
            "04_cmyk_no_gcr_ablation",
            "4. Ablation: No GCR (CMY-Only Shadows, GCR 0.0)",
            {
                "preset": "03_fine_wavy_banknote",
                "cmykMode": "rosette_dedicated",
                "subjectWidthMm": args.subject_width_mm,
                "marginMm": 6.0,
                "pitchMm": 0.42,
                "nibMm": 0.22,
                "waveAmpMm": 0.70,
                "gcr": 0.0,
                "kStart": 0.05,
                "whitePoint": 0.90,
                "usmAmount": 0.65,
                "minStrokeMm": 0.25,
                "exportPerChannel": False,
            },
        ),
    ]

    cli_js = Path(__file__).parent / "cmyk_cli.mjs"
    all_stats = []
    full_panels = []
    zoom_panels = []
    plate_panels = []

    # Detail crop focusing on peony (M) + sunflower (Y+K) + leaves (C+Y) + turquoise/cobalt vase (C+M)
    zoom_box = (int(out_w * 0.14), int(out_h * 0.14), int(out_w * 0.82), int(out_h * 0.76))
    zoom_size = (820, 750)

    with tempfile.NamedTemporaryFile(suffix=".rgb", delete=False) as tf:
        raw_rgb_path = tf.name
        tf.write(work.tobytes())

    try:
        for job_id, title, cfg in experiments:
            cmd = [
                "node",
                str(cli_js),
                raw_rgb_path,
                str(target_w),
                str(target_h),
                str(out_dir),
                job_id,
                str(out_w),
                str(out_h),
                json.dumps(cfg),
            ]
            res = subprocess.run(cmd, check=True, capture_output=True, text=True)
            stats = json.loads(res.stdout.strip())
            all_stats.append(stats)
            print(f"[OK] {job_id}: paths={stats['totalPaths']}, penDown={stats['penDownMeters']}m")

            rgb_file = out_dir / f"{job_id}_preview.rgb"
            img = Image.frombytes("RGB", (out_w, out_h), rgb_file.read_bytes())
            img.save(out_dir / f"{job_id}_preview.png")
            rgb_file.unlink()

            full_panels.append((
                f"{title} [{stats['penDownMeters']}m]",
                img.resize((780, int(780 * out_h / out_w)), Image.Resampling.LANCZOS),
            ))
            zoom_panels.append((title, img.crop(zoom_box).resize(zoom_size, Image.Resampling.LANCZOS)))

            if cfg.get("exportPerChannel"):
                for key, label in [
                    ("Y", "Plate 1: Yellow (Y · 0° — Plot 1st)"),
                    ("C", "Plate 2: Cyan (C · 15° — Plot 2nd)"),
                    ("M", "Plate 3: Magenta (M · 75° — Plot 3rd)"),
                    ("K", "Plate 4: Black (K · 45° — Plot 4th)"),
                ]:
                    pf = out_dir / f"{job_id}_plate_{key}.rgb"
                    pimg = Image.frombytes("RGB", (out_w, out_h), pf.read_bytes())
                    pimg.save(out_dir / f"{job_id}_plate_{key}.png")
                    pf.unlink()
                    ch_s = stats["channels"][key]
                    plate_panels.append((
                        f"{label} [{ch_s['penDownMeters']}m, {ch_s['paths']} paths]",
                        pimg.resize((760, int(760 * out_h / out_w)), Image.Resampling.LANCZOS),
                    ))
    finally:
        if os.path.exists(raw_rgb_path):
            os.unlink(raw_rgb_path)

    make_grid(full_panels, out_dir / "cmyk_comparison_2x2.png", cols=2)
    make_grid(zoom_panels, out_dir / "cmyk_detail_zoom_2x2.png", cols=2)
    if plate_panels:
        make_grid(plate_panels, out_dir / "cmyk_4_plates_breakdown.png", cols=2)

    (out_dir / "cmyk_stats.json").write_text(json.dumps(all_stats, indent=2), encoding="utf-8")
    print(f"CMYK study saved to {out_dir}")


if __name__ == "__main__":
    main()
