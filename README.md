# Engraving Plotter Studio — 钢笔雕刻与交叉排线 SVG 工坊

A pure-vector, fixed-width pen-plotter SVG studio & research repository for converting photographs into **Engraving & Cross-Hatching** line art (zero raster auto-tracing, zero stroke-width swell), supporting both **Monochrome** and **CMYK 4-Plate Color Separation** for **Inkscape** and **`vpype`** plotting workflows.

> Architectural Invariant: **Method in the Cloud, Data at Local** (see [AGENTS.md](./AGENTS.md)). Source code, schemas, and docs live in Git; user photos and exported SVGs stay outside the repo under `ENGRAVING_DATA_DIR`.

## Packaged Engraving Workflows (`v0.2.0`)

1. **`01_baseline_3band_tonal`** — Classic 3-Band Tonal Cross-Hatch (fast, bold, low path count).
2. **`02_fine_7level_tonal_band`** — High-Detail 7-Level Progressive Octave Tonal Band (`4p → 2p → 1p` same-direction subdivision + `48°` diamond lozenge cross-hatch + sub-pixel exact threshold crossings).
3. **`03_fine_wavy_banknote`** — High-Detail 7-Level Banknote Wavy Screen (smooth Cubic Bézier harmonic waves + 7-level octave interleaving, zero swell).
4. **`04_fine_wavy_relief_feathered`** — Relief-Bent Wavy Screen + Feathered Highlights (low-pass relief contour bend + delicate dashed highlight taper).

## Color Separation Modes

- **Monochrome Engraving**: Single-pen 3-layer or 4-layer Inkscape SVG.
- **Scheme 1 — CMYK 4-Plate Separation (`v0.2.0`)**:
  - Parametric **GCR (Gray Component Replacement, default `85%`)** + low Black Start (`kStart = 0.05`) + micro-ink cutoff (`0.06`) to eliminate muddy shadows and neutral-gray rainbow fringe.
  - Classic moiré-free screen angles in physical lightest-to-darkest plotting order: **`Y 0° → C 15° → M 75° → K 45°`**.
  - **Dedicated-Angle Rosette** (recommended) & **Full Cross-Hatch** plate strategies, per-channel ink multipliers, multiplicative subtractive live preview, automatic **corner registration crosshairs (`layer-0-registration`)**, combined 4-layer Inkscape SVG export, and 4 separate per-channel `Y/C/M/K` SVG export.

## Features

- **Offline-Ready Web App (`web/`)**: Drag-and-drop image upload, auto-crop white margins, exact **Subject Physical Size** (`inch` / `mm` with `4"×6"`, `5"×7"`, `A5`, `A4` presets), **Pen Nib Width** (`0.10–0.80 mm`), **Grid Pitch** with live ink-bleed ratio meter, 200–300% zoom/pan loupe, pen-up travel preview, and one-click **Inkscape-native layered SVG export** (`inkscape:groupmode="layer"`).
- **NAS-Ready Containerization**: Unified single-port Node.js 22 server (`server/server.mjs`), non-root `Dockerfile`, `docker-compose.yml`, `/api/health`, and `STARTUP_GUIDE.md`.
- **CLI Batch Engines (`src/engraving_lab/`)**: High-precision batch runners for monochrome (`run_baroque_frame_4x6.py`) and CMYK 4-plate separation (`run_cmyk_study.py` + `cmyk_cli.mjs`).

## Quickstart

```bash
# Local (Node.js 22+, zero npm dependencies)
ENGRAVING_DATA_DIR=~/pen_ink_references PORT=8000 node server/server.mjs
# Open http://localhost:8000

# Or Docker / Home NAS
cp .env.example .env
docker compose up -d --build
```

See [STARTUP_GUIDE.md](./STARTUP_GUIDE.md) for NAS migration and CLI batch instructions.

## Documentation

- [拆色方案 1：CMYK 四色通道拆色与纯矢量雕刻实测指南](./docs/cmyk_separation_study.md)
- [AxiDraw SE/A3 Work Instructions (`vpype` + `axicli`)](./docs/axidraw_work_instructions.md)
- [PaxieBot Work Instructions (`vpype` + `vpype-gcode` + `paxiecli`)](./docs/paxiebot_work_instructions.md)
- [vpype + Inkscape 实战使用手册](./docs/vpype_and_inkscape_guide.md)
- [钢笔画历史、风格与现当代画家调研](./docs/pen_and_ink_research.md)
- [传统雕版、Photoshop 滤镜与 SVG 绘图仪架构分析](./docs/engraving_svg_plotter_research.md)
- [Illustrator 原生矢量雕刻调研与石膏像实测](./docs/illustrator_vector_engraving_and_bust_study.md)
- [风格元数据目录](./docs/style_catalog.json)
