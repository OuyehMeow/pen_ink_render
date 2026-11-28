# PaxieBot Work Instructions (Inkscape → `vpype` → `paxiecli`)

Standard Operating Procedure (SOP) for plotting Inkscape SVGs on **PaxieBot** (Kuixiang 4-motor stepper-Z GRBL plotter) from Windows Command Prompt (`cmd`) using `vpype` + `vpype-gcode` + [`paxiecli.py`](../src/plotter_tools/paxiecli.py).

> Uses the **exact same Inkscape layout and `prep.vpy` optimization recipe** as [AxiDraw Work Instructions](./axidraw_work_instructions.md) — top-left `(0, 0)` origin in `mm`!

---

## 1. Verified Hardware & Protocol Baseline

| Component | Verified Value | Source |
|---|---|---|
| **Firmware / Protocol** | Standard plaintext **Grbl_ESP32 `1.3a`** (`\n` terminated, `$22=0`, `$1=25`) | Verified via `paxiecli.py info` (`Name=paixi`) |
| **USB-Serial Interface** | **CH340**, `115200` baud, **8N1**, `RTS=True`, `DTR=True` | Auto-detected (`VID:PID=1A86:7523`, e.g. `COM4`) |
| **Pen-Lift Mechanism** | **Stepper Z-axis** (4-motor, `$102=50` steps/mm, `$122=8000` accel) | `Grbl.json` (`type: "Stepper"`) |
| **Pen Up / Pen Down** | **Up:** `G1G90 Z0.0F5000` / **Down:** `G1G90 Z2.6F5000` | `Grbl.json`, `Cached pages/*.gcode` |
| **Origin** | **Physical Top-Left `(0, 0)`** via `G92 X0.0 Y0.0 Z0` at start | Floating zero (`$20=0, $21=0, $22=0`) |
| **Axis Mapping** | Page **Right (`+svg_x`)** → Machine **`+X` (Right)**<br>Page **Down (`+svg_y`)** → Machine **`+Y` (Down)** | Physically verified by jog test (no axis swap!) |
| **Flow Control** | GRBL character-counting buffer (`100`-byte window) | `machine/f/b.class` (`grbl.a.e() == 100`) |

---

## 2. One-Time Setup (`cmd`)

Make sure your plotter venv is active (`C:\plotter-env\Scripts\activate.bat`) and `vpype-gcode` + `pyserial` are installed.

### A. Copy `paxiecli.py` and Install `vpype-gcode` Profiles
Copy [`src/plotter_tools/paxiecli.py`](../src/plotter_tools/paxiecli.py) to `C:\plotter\paxiecli.py`, and copy [`src/plotter_tools/paxiebot_vpype.toml`](../src/plotter_tools/paxiebot_vpype.toml) to `%USERPROFILE%\.vpype.toml` (or create it from `cmd`):

```bat
copy src\plotter_tools\paxiecli.py C:\plotter\paxiecli.py
copy src\plotter_tools\paxiebot_vpype.toml "%USERPROFILE%\.vpype.toml"
```

### B. Create `C:\plotter\paxiebot_conf.py`
```bat
(
echo # Serial port: "auto" detects CH340 automatically, or set e.g. "COM6"
echo port = "auto"
echo baud = 115200
echo # Stepper Z heights in mm -- positive Z moves pen DOWN onto paper
echo z_up = 0.0
echo z_down = 2.6
echo z_speed = 5000
echo # GRBL RX buffer window in bytes -- matches KDraw
echo rx_buffer_size = 100
) > C:\plotter\paxiebot_conf.py
```

### C. Verify Shared `C:\plotter\prep.vpy` Exists
Same file used for AxiDraw:
```text
filter --min-length 0.30mm
linemerge --tolerance 0.20mm
reloop
linesort --two-opt
stat
```

---

## 3. First-Time Hardware Sanity Check (No Pen Loaded!)

Run this **once** with an empty pen holder parked near the **middle** of the bed:

```bat
:: 1. Find PaxieBot's COM port (look for CH340)
python C:\plotter\paxiecli.py ports

:: 2. Query GRBL firmware ($I), live status (?), and EEPROM settings ($$)
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py info

:: 3. Verify physical axis directions with gentle 10 mm jogs
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py jog --dx 10
::   -> Carriage should move 10 mm RIGHT

python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py jog --dy 10
::   -> Carriage should move 10 mm DOWN

:: 4. Verify stepper Z pen lift (down 2.6 mm, pause, back up to 0.0 mm)
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py cycle
```

*(Note: `$1=25` relaxes the motors 25 ms after stopping, so you can gently position the carriage by hand to the physical **Top-Left** corner whenever it is idle.)*

---

## 4. Standard Operating Procedure (Every Plot)

### Step 1 — Prepare SVG in Inkscape
Identical to the AxiDraw SOP:
1. **Document Properties** (`Shift+Ctrl+D`): **Display units = `mm`**, **Scale = `1.0`**, page size set to your paper.
2. **Layers** (`Shift+Ctrl+L`): numbered top-level layers (`1 - Primary`, `2 - Lozenge`, `3 - Core Shadow`, etc.).
3. **Strokes only** (no fills; convert text/shapes to paths or use Hershey Text).
4. Save `artwork.svg`.

---

### Step 2 — Activate Environment in `cmd`
```bat
C:\plotter-env\Scripts\activate.bat
```

---

### Step 3 — Optimize & Convert SVG → G-Code (`vpype`)

#### All Layers (Single Pen)
```bat
vpype read "C:\path\to\artwork.svg" -I C:\plotter\prep.vpy show --show-pen-up gwrite -p paxiebot C:\plotter\ready.gcode
```

#### Single Layer Export (Multi-Pen Workflow)
- **Layer 1** (uses `paxiebot` profile — includes `G92 X0.0 Y0.0 Z0` origin zero):
  ```bat
  vpype read "C:\path\to\artwork.svg" ldelete --keep 1 -I C:\plotter\prep.vpy gwrite -p paxiebot C:\plotter\layer1.gcode
  ```
- **Layer 2+** (uses `paxiebot_layer` profile — **no `G92`**, preserves Layer 1's exact origin!):
  ```bat
  vpype read "C:\path\to\artwork.svg" ldelete --keep 2 -I C:\plotter\prep.vpy gwrite -p paxiebot_layer C:\plotter\layer2.gcode
  ```

*(Available profiles in `.vpype.toml`: `paxiebot` = fine `F3000`, `paxiebot_layer` = Layer 2+ without `G92`, `paxiebot_fast` = KDraw `F8000`, `paxiebot_dry` = air-plot `Z0.0`, `paxiebot_rot90` = optional KDraw-style 90° rotated layout from top-right.)*

---

### Step 4 — Offline Bounds & Time Check
```bat
python C:\plotter\paxiecli.py preview C:\plotter\ready.gcode
```
Verify:
- `Machine X` is **`[0.00, +page_width]` mm** (fits inside PaxieBot's Left→Right X rail)
- `Machine Y` is **`[0.00, +page_height]` mm** (fits inside PaxieBot's Top→Bottom Y rail)
- `Machine Z` is **`[0.00, 2.60]` mm**

---

### Step 5 — Park Origin, Calibrate Pen, & Air-Trace Bounding Box

1. **Position the pen at the top-left corner of your taped paper** (jog with `paxiecli.py jog --dx ... --dy ...` or slide by hand while powered off / sleeping).
2. **Clamp the pen at exact height:**
   - With Z at `0.0` (pen UP), clamp the pen so the tip hovers **`~1.5–2.0 mm` above the paper** (so moving Z down by `2.6 mm` gives clean, gentle contact without crushing the nib).
   - Test on scrap paper under the tip:
     ```bat
     python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py cycle
     ```
   - Too light? Test `--z-down 2.8`. Too hard? Test `--z-down 2.2`. Update `z_down` in `C:\plotter\paxiebot_conf.py` once dialed in.
3. **Air-trace the exact artwork bounding box (Pen stays UP at `Z=0.0`!):**
   ```bat
   python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py box C:\plotter\ready.gcode
   ```
   Confirm the pen traces cleanly inside your paper margins and returns to top-left `(0, 0)`.

---

### Step 6 — Fire the Plot!

#### Single-Pen Plot
```bat
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py plot C:\plotter\ready.gcode
```

#### Useful Runtime Overrides (No Need to Re-run `vpype`)
```bat
:: Full path dry-run in the air (Z stays at 0.0 mm)
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py plot C:\plotter\ready.gcode --dry-run

:: Override pen-down depth on the fly (e.g. gentler 2.3 mm contact)
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py plot C:\plotter\ready.gcode --z-down 2.3

:: Multi-pen Layer 2 (guarantees G92 is NOT re-sent even if file has it)
python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py plot C:\plotter\layer2.gcode --no-zero
```

---

### Step 7 — Emergency Stop (`Ctrl+C`) & Teardown

- **Emergency stop mid-plot:** Press **`Ctrl+C`** in `cmd`. `paxiecli.py` automatically:
  1. Sends GRBL **Feed Hold (`!`)** to decelerate cleanly without losing steps.
  2. Sends **Soft Reset (`0x18`)** to clear remaining queued XY moves.
  3. Unlocks (`$X`) and executes a **relative Z lift (`G91 G1 Z-...`)** so the pen lifts off the paper safely even though `0x18` cleared `G92`.
  - *(Note: after an emergency stop or `sleep`, run `python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py wake` to clear any `Hold`/`Alarm`/`Sleep` state back to `<Idle>`, then re-position to top-left and re-zero before starting a new plot.)*
- **Normal completion:** The pen lifts to `Z0.0` and returns to `X0 Y0` (top-left of your paper).
- **Disengage motors when done:**
  ```bat
  python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py sleep
  ```
  Cap your pen immediately. (To wake back up later: `python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py wake`.)

---

## 5. Speed & Z-Depth Tuning Quick Reference

| Pen Type | Draw Feedrate (`F`) | Travel (`F`) | `z_down` (mm) | Notes |
|---|---|---|---|---|
| **Fine Technical / Micron (0.13–0.25 mm)** | `2000–3000` | `6000` | `2.2–2.6` | Use `paxiebot` profile; light touch protects fine nibs |
| **Fountain Pen (EF / F)** | `1500–2500` | `5000` | `2.3–2.6` | Slower draw feedrate prevents railroading/skipping |
| **Ballpoint / Gel / Rollerball** | `3500–5000` | `7000` | `2.6–2.8` | Slightly firmer Z contact helps ball roll cleanly |
| **Fast Sketch / Felt-Tip** | `6000–8000` | `8000` | `2.4–2.6` | Use `paxiebot_fast` profile (matches KDraw default) |

*(To tweak XY speed permanently, edit `F3000` / `F6000` in `%USERPROFILE%\.vpype.toml`.)*

---

## 6. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| `Could not auto-detect PaxieBot CH340 port` | CH340 driver not installed or USB unplugged | Run `python C:\plotter\paxiecli.py ports`; install `CH340Driver.exe` if missing; pass `-p COM6` |
| `Access is denied` on `COM6` | KDraw, UGS, or Candle is still holding the serial port | Close KDraw / other serial apps and retry |
| `GRBL alarm` or `error:9` (G-code locked out) | Machine is in GRBL Alarm state | Run `python C:\plotter\paxiecli.py -f C:\plotter\paxiebot_conf.py unlock` (`$X`) |
| Pen doesn't touch paper (or presses too hard) | Pen clamped too high/low or `z_down` needs tuning | Re-test with `cycle --z-down 2.4` / `2.8` and update `z_down` in `paxiebot_conf.py` |
| Plot starts in the wrong place | Pen wasn't at paper top-left when `G92` ran | Always jog/park at top-left first and verify with `paxiecli.py box ready.gcode` |
| Layer 2 is misaligned with Layer 1 | Pen head shifted or `G92` ran after head moved | Don't touch carriage between layers; use `paxiebot_layer` profile or `--no-zero` |
| Stuttering / slow tiny arcs | Single-step mode enabled or huge node density | Don't pass `--single-step`; optionally add `linesimplify -t 0.04mm` to `prep.vpy` |
