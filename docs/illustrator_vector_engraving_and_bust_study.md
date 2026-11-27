# Illustrator Vector Engraving / Halftone Survey & High-Detail Plaster Bust Study

> Pure-text documentation saved in the Git repository (`docs/`). All generated SVGs, subjects, and rendered preview PNGs live externally under `/home/antigravity/pen_ink_references/`.

## 1. Native Vector Engraving & Halftone Methods in Adobe Illustrator

1. **Astute Graphics — WidthScribe (`Width Stamp`)**: Samples luminance along arbitrary vector line sets (parallel, wavy, spiral, custom contours) to apply native Illustrator Variable Width Profiles and highlight dash/cutouts. Best print/screen engraving look; for fixed-nib plotters, its highlight dash-feathering and custom base-line topology are directly reusable.
2. **Astute Graphics — Phantasm & Open-Source CEP `Halftone Pro` (`petra-dot/halftone-pro`)**: Zero rasterization; generates native vector dots, luma-modulated wavy Catmull-Rom-to-Cubic-Bézier lines, and multi-pass cross-hatch lines directly in Illustrator.
3. **Lost Minds — Vectoraster 8 / Paragraphic**: Dedicated parametric vector halftone engine exporting SVG/PDF directly into AI/plotter workflows. Key plotter-friendly ideas: **Varied Density Patterns** (luminance drives spacing/density) and **Source-Modulated Distortions** (luminance/gradient gently bends wave geometry without requiring variable stroke width).
4. **Native Illustrator `Object -> Blend` + Clipping / Dashed Stroke**: Manual/semi-auto vector cross-hatching (e.g., Tracie Ching portrait workflow).

## 2. Five Algorithmic Upgrades for Fine-Detail Fixed-Width Engraving (No Swell)

Implemented in [`src/engraving_lab/engraving_engine.mjs`](../src/engraving_lab/engraving_engine.mjs) and tested via [`src/engraving_lab/run_bust_experiments.py`](../src/engraving_lab/run_bust_experiments.py) on `apollo_plaster_bust.jpg` (`896x1200`):

1. **Full-Resolution Bilinear Sampling + Unsharp Masking (USM)**: Enhances delicate bright-on-bright plaster relief (eyelids, nostrils, lip bevels, hair curls) before thresholding.
2. **Engraving-Grade Physical Pitch**: Tightened from `1.65 mm` down to `0.54–0.56 mm` on a `180 x 241.1 mm` sheet (~320 primary lines, calibrated for `0.2 mm` fineliners).
3. **Sub-Pixel Iso-Boundary Bisection (`0.04 px` accuracy)**: 5-step binary search at every luminance threshold crossing makes line terminations carve razor-sharp facial features.
4. **Progressive Octave Interleaving (7 Tone Levels, Zero Swell)**: Same-direction dyadic pitch subdivision (`4p -> 2p -> 1p` across slots `k mod 4`) before introducing `48°` lozenge cross-hatching (`2p -> 1p`), core shadow (`-48°`), and deep occlusion passes.
5. **Low-Pass Relief Displacement + Highlight Dash-Feathering**: Gently wraps wavy curves across broad sculptural forms while softly breaking outer-octave highlight lines into fine engraved dashes.

## 3. Experimental Plotter Metrics (`180 mm x 241.1 mm`)

| Preset | Pitch / Nib | SVG Paths | Pen-Down | Pen-Up | SVG Size |
| :--- | :--- | ---: | ---: | ---: | ---: |
| `01_baseline_3band_tonal` | `1.65 mm` / `0.32 mm` | `2,057` | `60.17 m` | `6.43 m` | `87 KB` |
| `02_fine_7level_tonal_band` | `0.56 mm` / `0.21 mm` | `13,653` | `222.99 m` | `16.77 m` | `570 KB` |
| `03_fine_wavy_banknote` | `0.56 mm` / `0.21 mm` | `13,740` | `226.52 m` | `17.21 m` | `4.2 MB` |
| `04_fine_wavy_relief_feathered` | `0.54 mm` / `0.20 mm` | `15,000` | `232.38 m` | `17.76 m` | `3.2 MB` |

**Next Practical Plotter Optimization**: Roughly 65% of pen-down travel is spent cross-hatching the dark studio background; separating foreground subject from a lighter vignette/single-pass background will reduce plot length to ~65–80 m and prevent ink saturation on paper.
