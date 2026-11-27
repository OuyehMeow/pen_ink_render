# Engraving & Cross-Hatching: From Traditional Craft & Photoshop Filters to Plottable SVG Curves

> Architectural reference document for converting raster images into master-grade Engraving & Cross-Hatching SVG curves optimized for physical pen plotters.

---

## 1. Traditional Master Engraving & Cross-Hatching Grammar

1. **Form-Following Curvature (Cross-Contour)**: Strokes curve around 3D surface geometry (principal curvature) rather than lying flat.
2. **Lozenge Cross-Hatching Discipline**: Primary pass sets tone/volume; secondary cross-hatch intersects at **$30^\circ\text{–}60^\circ$** (diamond *lozenges*, avoiding flat $90^\circ$ meshes and $<20^\circ$ moiré); tertiary pass darkens core shadows (or uses *dot-and-lozenge* interstitial marks).
3. **Dual Tone Levers**: Ink coverage $D \approx 1 - \prod_{k}(1 - w_k / p_k)$ combines width $w_k$ and spacing $p_k$. Because standard plotter pens have fixed nib width $w$, tone is controlled via **adaptive spacing**, **multi-angle layering**, **tapered parallel offset ribbons** (emulating burin swell), and **multi-pen layers** (e.g., `0.1 mm` + `0.3 mm`).
4. **Value Grouping & Paper-White Discipline**: 4–5 clean tonal bands; brightest highlights remain untouched paper white.
5. **Selective Contours & Feathered Transitions**: Outlines strengthen in crevices and vanish on lit edges; hatch lines stagger/taper across shadow boundaries rather than ending in abrupt cliffs.

---

## 2. Deconstructing Photoshop Engraving & Cross-Hatching Methods

- **Method A — Multi-Threshold Tonal Banding + Layered Line Screens (Spoon Graphics / Banknote style)**: Pre-built wavy parallel screens at increasing stroke weights and rotated angles, clipped by incremental `Threshold` masks. Key lesson: stepping two bands in the *same* direction before adding a rotated cross-hatch prevents harsh posterized seams.
- **Method B — Continuous Ramp Pattern + `Hard Mix` (Texturelabs / Lined Halftone style)**: Blending the image against a continuous grayscale distance-ramp wave pattern $P(x,y)$ via `Hard Mix` ($I + P < 255$) smoothly widens lines in shadows and tapers them to zero in highlights. Optional `Filter -> Distort -> Displace` bends lines gently around bright/dark forms.
- **Method C — Edge Extraction Layer (`Oil Paint` + `Find Edges`/`High Pass`)**: Edge-preserving smoothing removes noise before overlaying crisp structural lines.
- **Why raster PS cannot be directly plotted**: Produces filled variable-width polygons (double-traced by plotters), hard-clipped micro-stubs (paper tearing/blotting), and global flat angles.

---

## 3. Photo -> SVG Curve -> Pen Plotter Architecture

1. **Stage 1 — Preprocessing**: Perceptual luminance + Bilateral / Anisotropic Kuwahara edge-preserving smoothing + 5-zone S-curve tone shaping (preserving pure white highlights).
2. **Stage 2 — Direction Field**: Structure Tensor -> iterative **Edge Tangent Flow (ETF)** *(Kang, Lee & Chui 2007)* blended with a subtle base engraving wave field by local tensor coherence $\alpha(x,y)$ so strokes hug strong forms without swirling in flat regions.
3. **Stage 3A — Structural Contours**: Flow-based Difference of Gaussians (**FDoG**) -> Zhang-Suen skeletonization -> smooth vector contour paths gated by shadow depth.
4. **Stage 3B — Multi-Layer Flow Streamlines**: Variable-density evenly-spaced streamlines *(Jobard & Lefer 1997 / Mebarki 2005)* integrated via RK2/RK4:
   - Layer 1 ($L < 0.85$): Primary flow $\mathbf{v}(x,y)$ with adaptive spacing $d_{\text{sep}}(L)$.
   - Layer 2 ($L < 0.52$): Rotated cross-hatch $R(45^\circ)\mathbf{v}(x,y)$ for copperplate lozenges.
   - Layer 3 ($L < 0.25$): Core shadow $R(-45^\circ)\mathbf{v}(x,y)$.
   - **Hysteresis Feathering**: Separate seed threshold $T_{\text{seed}}$ and stop threshold $T_{\text{stop}} > T_{\text{seed}}$ with slight endpoint jitter prevents abrupt mask seams.
   - **Ribbon Swell Emulation**: Optional tapered parallel offset strokes ($\pm 0.55w$) in dark segments simulate copperplate burin line-weight variation with a fixed-width nib.
5. **Stage 4 — SVG Curve Fitting**: RDP polyline simplification + **Cubic Bézier fitting (Schneider / Catmull-Rom)** -> clean `<path d="M ... C ..."/>` grouped in `<g>` pen layers with physical millimeter `viewBox`.
6. **Stage 5 — Plotter Post-Processing (`vpype`)**: Short-stroke culling ($< 0.8\text{ mm}$), `linemerge`, `linesort` (nearest-neighbor + 2-opt pen-up travel minimization), and ink-bleed pitch calibration ($\ge 0.85w$).

---

## 4. Key References
- Kang, Lee & Chui (2007/2009), *Coherent Line Drawing* / *Flow-Based Image Abstraction*.
- Jobard & Lefer (1997), *Creating Evenly-Spaced Streamlines of Arbitrary Density*.
- Mebarki, Alliez & Devillers (2005), *Farthest Point Seeding for Efficient Placement of Streamlines*.
- Ostromoukhov (1999), *Digital Facial Engraving* (SIGGRAPH '99).
- Hertzmann & Zorin (2000), *Illustrating Smooth Surfaces*.
- Philbrick & Kaplan (2022), *A Primitive for Manual Hatching*.
- Open-source plotter stack: `vpype`, `plottertools/hatched`, `DrawingBotV3`.
