# AxiDraw Work Instructions (Inkscape → `vpype` → `axicli`)

Standard Operating Procedure (SOP) for plotting Inkscape SVGs on the **AxiDraw SE/A3** from Windows Command Prompt (`cmd`) using `vpype` + `axicli`.

---

## 1. Verified Hardware & Software Baseline

| Component | Verified Value | Notes |
|---|---|---|
| **Plotter Model** | **AxiDraw SE/A3** (`model = 2`) | Travel area: `430 × 297 mm` (use `model = 1` for V3 / SE/A4) |
| **Pen-Lift Servo** | **K-Power DMC809** (`penlift = 1`) | Digital coreless servo — uses standard PWM (`1`), *not* brushless narrow-band (`3`) |
| **Origin / Home** | **Top-Left `(0, 0)`** | Carriage pushed fully to back-left stop before plotting |
| **Python Environment** | `C:\plotter-env` (Python 3.12) | Contains `vpype 1.15.0`, `vpype-gcode`, `pyserial`, `axicli 3.9.6` |
| **Config Folder** | `C:\plotter\` | Holds `prep.vpy`, `axidraw_conf.py`, and transient `ready.svg` |

---

## 2. Config Files Reference

### `C:\plotter\prep.vpy` (Shared `vpype` Optimization Recipe)
```text
filter --min-length 0.30mm
linemerge --tolerance 0.20mm
reloop
linesort --two-opt
stat
```

### `C:\plotter\axidraw_conf.py` (AxiDraw CLI Configuration)
```python
# 1=V3 or SE/A4 (300x218mm), 2=V3/A3 or SE/A3 (430x297mm), 3=V3 XLX
model = 2

# 1=standard/coreless servo (K-Power DMC809), 3=narrow-band brushless servo
penlift = 1

# XY motion speed & acceleration (%)
speed_pendown = 25
speed_penup = 75
accel = 75

# Pen-lift heights (%) and rates (%)
pen_pos_up = 60
pen_pos_down = 30
pen_rate_lower = 50
pen_rate_raise = 75
pen_delay_down = 0
pen_delay_up = 0

# Strict file order (preserves vpype's linesort optimization)
reordering = 4

# Terminal progress bar and elapsed-time summary
progress = True
report_time = True
```

> **Edit anytime:** `notepad C:\plotter\axidraw_conf.py` or `notepad C:\plotter\prep.vpy`.

---

## 3. Standard Operating Procedure (Every Plot)

### Step 1 — Prepare SVG in Inkscape
1. Open **Document Properties** (`Shift+Ctrl+D`):
   - Set **Display units = `mm`**, **Scale = `1.0`**.
   - Set exact paper width & height (within `430 × 297 mm` for SE/A3).
2. Open **Layers and Objects** (`Shift+Ctrl+L`):
   - Organize multi-pen work into numbered top-level layers (e.g., `1 - Primary`, `2 - Lozenge`, `3 - Core Shadow`, `4 - Signature`).
   - Prefix non-plotting reference/margin layers with `%` (e.g., `%guide`) so AxiDraw skips them automatically.
3. Ensure all art is **strokes only** (no fills; convert text/shapes via `Path → Object to Path`, or use `Extensions → Text → Hershey Text`).
4. Save the SVG (e.g., `artwork.svg`).

---

### Step 2 — Activate Environment in `cmd`
Open **Command Prompt (`cmd`)** and activate the plotter virtual environment:
```bat
C:\plotter-env\Scripts\activate.bat
```
Confirm the prompt starts with `(plotter-env)`.

---

### Step 3 — Machine Setup & Pen Alignment
Connect USB and 9V power to the AxiDraw, then run:

```bat
:: 1. Verify USB connection, firmware, and voltage
axicli -f C:\plotter\axidraw_conf.py -m sysinfo

:: 2. Raise pen and disengage XY motors
axicli -f C:\plotter\axidraw_conf.py -m align
```

3. **Home the carriage manually:** Gently slide the carriage fully to the **top-left Home Corner**.
4. **Tape paper down squarely:** Align the top-left corner of your paper directly under the pen home position.
5. **Clamp the pen at exact height:**
   ```bat
   :: Lower pen to pen_pos_down (30%)
   axicli -f C:\plotter\axidraw_conf.py -m toggle
   ```
   - Slide the pen down until the tip **just rests on the paper** (on scrap paper under the tip if using wet ink), then tighten the thumbscrew gently.
   ```bat
   :: Raise pen back to pen_pos_up (60%)
   axicli -f C:\plotter\axidraw_conf.py -m toggle

   :: Optional: quick down-then-up check
   axicli -f C:\plotter\axidraw_conf.py -m cycle
   ```
   Verify the pen tip clears the paper cleanly (`3–5 mm`) when up and makes steady contact when down.

---

### Step 4 — Optimize & Preview with `vpype`
Replace `"C:\path\to\artwork.svg"` with your SVG path:

```bat
vpype read "C:\path\to\artwork.svg" -I C:\plotter\prep.vpy show --show-pen-up write C:\plotter\ready.svg
```

- Inspect the **preview window**: confirm orientation, margins, and minimal red pen-up travel.
- Close the preview window so `vpype` finishes writing `C:\plotter\ready.svg`.
- Check the terminal `stat` output to confirm total drawing length and bounding box fit your paper.

*(Optional — offline time estimate without moving the plotter:)*
```bat
axicli C:\plotter\ready.svg -f C:\plotter\axidraw_conf.py --preview
```

---

### Step 5 — Execute the Plot

#### Option A: Single-Pen Plot (All Visible Layers)
```bat
axicli C:\plotter\ready.svg -f C:\plotter\axidraw_conf.py -o C:\plotter\progress.svg
```

#### Option B: Multi-Pen / Layer-by-Layer Plot
Plot one numbered layer at a time, swapping pens between commands (carriage automatically returns to home `(0, 0)` after each layer):

```bat
:: Layer 1
axicli C:\plotter\ready.svg -f C:\plotter\axidraw_conf.py -m layers --layer 1

:: Swap pen (check height with -m toggle if pen length changed), then Layer 2
axicli C:\plotter\ready.svg -f C:\plotter\axidraw_conf.py -m layers --layer 2
```

> **Tip:** Passing `-o C:\plotter\progress.svg` saves live progress if you pause mid-plot, enabling exact resume later.

---

### Step 6 — Pause, Emergency Stop, and Resume

- **To pause safely:** Press **`Ctrl+C`** in `cmd` or press the **physical pause button** on the left side of the AxiDraw. The pen lifts cleanly after finishing the current segment and writes progress into `C:\plotter\progress.svg`.
- **To return home while paused** (e.g., to refill/replace a drying pen):
  ```bat
  axicli C:\plotter\progress.svg -f C:\plotter\axidraw_conf.py -m res_home -o C:\plotter\progress_home.svg
  ```
- **To resume from home** (must use the **same** config file and pen height):
  ```bat
  axicli C:\plotter\progress_home.svg -f C:\plotter\axidraw_conf.py -m res_plot -o C:\plotter\progress.svg
  ```

---

### Step 7 — Post-Plot Teardown
1. Once plotting finishes and the carriage returns to home, disengage the motors and remove/cap your pen immediately:
   ```bat
   axicli -f C:\plotter\axidraw_conf.py -m align
   ```
2. Cap technical/fountain pens right away to prevent tip drying.

---

## 4. Speed & Pen Tuning Quick Reference

| Pen Type | `speed_pendown` | `accel` | `pen_rate_lower` | `pen_delay_down` | Notes |
|---|---|---|---|---|---|
| **Fine Technical / Micron (0.13–0.25 mm)** | `20–30` | `50–75` | `40–50` | `0–20 ms` | Smooth curves, prevents nib bounce |
| **Fountain Pen (EF / F)** | `15–25` | `50` | `30–40` | `25–50 ms` | Gives ink time to start flowing on touchdown |
| **Ballpoint / Gel / Rollerball** | `30–45` | `75` | `50` | `0 ms` | Faster; add slight rubber-band weight if skipping |
| **Brush / Felt-Tip Marker** | `20–30` | `50` | `25–35` | `0–30 ms` | Slow lower prevents splayed tip |

**Override any option on the fly** without editing `axidraw_conf.py`:
```bat
axicli C:\plotter\ready.svg -f C:\plotter\axidraw_conf.py --speed_pendown 20 --pen_delay_down 30
```

**Useful Inkscape Layer-Name Escape Codes** (honored by `axicli` automatically):
- `%notes` — skip layer (never plotted)
- `!pause` — force a pause before this layer (for manual pen swap in single-run mode)
- `1+S20 Primary` — Layer `1` with pen-down speed overridden to `20%`
- `2+H25 Shadow` — Layer `2` with pen-down height overridden to `25%`
- `+D1000` — pause `1000 ms` at the start of the layer

---

## 5. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| `Config file ... contains a syntax error` | Invalid Python syntax (e.g., `ECHO is on.` from `cmd`) | Open with `notepad C:\plotter\axidraw_conf.py` and verify valid Python assignments only |
| `NameError: name '_name' is not defined` in `vpype` | Passing `--layer-label "%_name%"` on `write` | Omit `--layer-label`; `vpype write` preserves Inkscape layer names automatically |
| `Unable to find an AxiDraw` | USB unplugged, no 9V power, or Inkscape extension holding port | Reconnect USB + 9V power, close any active Inkscape AxiDraw dialog, re-run `axicli -m sysinfo` |
| Drawing clipped or stops early | Wrong `model` in `axidraw_conf.py` | Confirm `model = 2` for **SE/A3** (`430 × 297 mm`) or `model = 1` for **SE/A4** (`300 × 218 mm`) |
| Pen drags between strokes | `pen_pos_up` too low or pen clamped too deep | Re-run `-m toggle`, re-clamp pen slightly higher, or raise `pen_pos_up` (e.g., `65–70`) |
| Missing start of strokes / faint dots | Pen lowering too fast or ink slow to start | Lower `pen_rate_lower` to `30–40` and set `pen_delay_down = 25` |
| Plot order looks unoptimized / slow | AxiDraw re-sorted paths or `prep.vpy` was skipped | Confirm `reordering = 4` in `axidraw_conf.py` and always run `-I C:\plotter\prep.vpy` |
