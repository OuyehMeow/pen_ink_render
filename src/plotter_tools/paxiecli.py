#!/usr/bin/env python3
"""
paxiecli.py — Lightweight GRBL 1.1 CLI controller for PaxieBot (Kuixiang 4-motor stepper-Z plotter).

Protocol verified by reverse-engineering KDraw (com.kenjoy.kenjoycnc.machine.grbl.a):
  - USB-Serial (CH340): 115200 baud, 8N1, RTS=True, DTR=True, LF (\n) line endings
  - Stepper Z pen lift: Z0.0 = pen UP, Z2.6 (configurable) = pen DOWN, F5000
  - Coordinate mapping (physically verified, Top-Left origin):
      Page Right (+svg_x) -> Machine +X (Right)
      Page Down  (+svg_y) -> Machine +Y (Down)
  - Flow control: GRBL character-counting buffer (100-byte in-flight window) or --single-step
"""

from __future__ import annotations

import argparse
from collections import deque
import math
import pathlib
import re
import sys
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple

try:
    import serial
    from serial.tools import list_ports
except ImportError:
    serial = None  # type: ignore
    list_ports = None  # type: ignore


DEFAULT_CONFIG: Dict[str, Any] = {
    "port": "COM6",
    "baud": 115200,
    "z_up": 0.0,
    "z_down": 2.6,
    "z_speed": 5000,
    "travel_speed": 6000,
    "draw_speed": 3000,
    "rx_buffer_size": 100,  # Matches KDraw grbl.a.e() == 100 bytes
    "timeout": 2.0,
}

COORD_RE = re.compile(r"([XYZF])(-?\d+(?:\.\d+)?)")


def load_config_file(path: Optional[str]) -> Dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if not path:
        return cfg
    p = pathlib.Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Config file not found: {p}")
    ns: Dict[str, Any] = {}
    exec(p.read_text(encoding="utf-8"), {}, ns)
    for k in DEFAULT_CONFIG:
        if k in ns:
            cfg[k] = ns[k]
    return cfg


def require_pyserial() -> None:
    if serial is None:
        print("Error: pyserial is not installed. Run: pip install pyserial", file=sys.stderr)
        sys.exit(1)


def list_serial_ports() -> List[Tuple[str, str, str]]:
    require_pyserial()
    results = []
    for p in list_ports.comports():
        results.append((p.device, p.description or "", p.hwid or ""))
    return results


def auto_detect_port(preferred: Optional[str]) -> str:
    if preferred and preferred.lower() != "auto":
        return preferred
    ports = list_serial_ports()
    for dev, desc, hwid in ports:
        tag = f"{desc} {hwid}".upper()
        if "CH340" in tag or "1A86:7523" in tag or "USB-SERIAL" in tag:
            return dev
    if len(ports) == 1:
        return ports[0][0]
    raise RuntimeError(
        "Could not auto-detect PaxieBot CH340 port. Run 'python paxiecli.py ports' "
        "and pass --port COMx (or set port in paxiebot_conf.py)."
    )


def parse_gcode_stats(lines: Iterable[str]) -> Dict[str, Any]:
    x = 0.0
    y = 0.0
    z = 0.0
    f = 3000.0
    min_x = float("inf")
    max_x = float("-inf")
    min_y = float("inf")
    max_y = float("-inf")
    min_z = float("inf")
    max_z = float("-inf")
    draw_mm = 0.0
    travel_mm = 0.0
    z_moves = 0
    pen_down = False
    strokes = 0
    est_seconds = 0.0
    cmd_lines = 0

    for raw in lines:
        line = raw.split(";", 1)[0].strip()
        if not line:
            continue
        cmd_lines += 1
        upper = line.upper()

        if upper.startswith("G92"):
            for axis, val_s in COORD_RE.findall(upper):
                val = float(val_s)
                if axis == "X":
                    x = val
                elif axis == "Y":
                    y = val
                elif axis == "Z":
                    z = val
            continue

        nx, ny, nz, nf = x, y, z, f
        has_xy = False
        has_z = False
        for axis, val_s in COORD_RE.findall(upper):
            val = float(val_s)
            if axis == "X":
                nx = val
                has_xy = True
            elif axis == "Y":
                ny = val
                has_xy = True
            elif axis == "Z":
                nz = val
                has_z = True
            elif axis == "F":
                nf = max(val, 1.0)

        f = nf
        if has_z:
            dz = abs(nz - z)
            min_z = min(min_z, nz)
            max_z = max(max_z, nz)
            if dz > 1e-6:
                z_moves += 1
                est_seconds += (dz / f) * 60.0
            was_down = pen_down
            pen_down = nz > 0.05
            if pen_down and not was_down:
                strokes += 1
            z = nz

        if has_xy:
            dist = math.hypot(nx - x, ny - y)
            if pen_down and not upper.startswith("G0"):
                draw_mm += dist
            else:
                travel_mm += dist
            est_seconds += (dist / f) * 60.0
            # Track bounds of non-zero moves (skip pure home G0 X0Y0 if it's the only point)
            if pen_down or not (abs(nx) < 1e-9 and abs(ny) < 1e-9 and upper.startswith("G90G0")):
                min_x = min(min_x, nx)
                max_x = max(max_x, nx)
                min_y = min(min_y, ny)
                max_y = max(max_y, ny)
            x, y = nx, ny

    if min_x == float("inf"):
        min_x = max_x = min_y = max_y = 0.0
    if min_z == float("inf"):
        min_z = max_z = 0.0

    return {
        "cmd_lines": cmd_lines,
        "strokes": strokes,
        "z_moves": z_moves,
        "min_x": min_x,
        "max_x": max_x,
        "min_y": min_y,
        "max_y": max_y,
        "min_z": min_z,
        "max_z": max_z,
        "page_w_mm": max_x - min_x,
        "page_h_mm": max_y - min_y,
        "draw_mm": draw_mm,
        "travel_mm": travel_mm,
        "est_seconds": est_seconds,
    }


def preprocess_gcode(
    raw_lines: Iterable[str],
    *,
    dry_run: bool = False,
    z_up: float = 0.0,
    z_down_override: Optional[float] = None,
    no_zero: bool = False,
) -> List[str]:
    """Clean G-code lines and apply optional --dry-run, --z-down, and --no-zero transforms."""
    out: List[str] = []
    for raw in raw_lines:
        line = raw.split(";", 1)[0].strip()
        if not line:
            continue
        upper = line.upper()
        if no_zero and upper.startswith("G92"):
            continue

        # Detect pure Z pen-lift/drop lines (e.g. G1G90 Z2.6F5000)
        if "Z" in upper and "X" not in upper and "Y" not in upper and not upper.startswith("G92"):
            m = re.search(r"Z(-?\d+(?:\.\d+)?)", upper)
            if m:
                z_val = float(m.group(1))
                if dry_run:
                    line = re.sub(r"[Zz]-?\d+(?:\.\d+)?", f"Z{z_up:.3f}", line)
                elif z_down_override is not None and z_val > z_up + 0.05:
                    line = re.sub(r"[Zz]-?\d+(?:\.\d+)?", f"Z{z_down_override:.3f}", line)
        out.append(line)
    return out


class GrblConnection:
    """Thin GRBL 1.1 serial wrapper matching KDraw's serial parameters and flow control."""

    def __init__(self, port: str, baud: int = 115200, timeout: float = 2.0, rx_buffer_size: int = 100, ser: Any = None):
        self.port = port
        self.baud = baud
        self.timeout = timeout
        self.rx_buffer_size = rx_buffer_size
        self._ser = ser
        self._external_ser = ser is not None
        self.banner: str = ""

    def __enter__(self) -> "GrblConnection":
        self.open()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()

    def open(self) -> None:
        if not self._external_ser:
            require_pyserial()
            self._ser = serial.Serial()
            self._ser.port = self.port
            self._ser.baudrate = self.baud
            self._ser.bytesize = serial.EIGHTBITS
            self._ser.stopbits = serial.STOPBITS_ONE
            self._ser.parity = serial.PARITY_NONE
            self._ser.timeout = 0.2
            self._ser.write_timeout = 5.0
            self._ser.rts = True
            self._ser.dtr = True
            self._ser.open()

        # Wait briefly for GRBL boot banner (CH340 DTR reset takes ~1.5-2s on Arduino/ATmega)
        deadline = time.monotonic() + 2.2
        while time.monotonic() < deadline:
            line = self._readline()
            if not line:
                continue
            if line.startswith("Grbl"):
                self.banner = line
                break
        if not self.banner:
            # Board did not reset on open; wake/query status with '?'
            self.write_raw(b"?")
            time.sleep(0.2)
            resp = self._readline()
            if resp:
                self.banner = resp

    def close(self) -> None:
        if self._ser is not None and not self._external_ser:
            try:
                self._ser.close()
            finally:
                self._ser = None

    def write_raw(self, data: bytes) -> None:
        assert self._ser is not None
        self._ser.write(data)
        self._ser.flush()

    def _readline(self) -> str:
        assert self._ser is not None
        raw = self._ser.readline()
        if not raw:
            return ""
        return raw.decode("utf-8", errors="replace").strip()

    def send_command(self, cmd: str, wait_ok: bool = True, read_timeout: float = 10.0) -> List[str]:
        """Send a single GRBL command line and collect response lines until 'ok' or 'error:'."""
        clean = cmd.strip()
        self.write_raw((clean + "\n").encode("ascii"))
        if not wait_ok:
            return []
        lines: List[str] = []
        deadline = time.monotonic() + read_timeout
        while time.monotonic() < deadline:
            resp = self._readline()
            if not resp:
                continue
            if resp.lower() == "ok":
                return lines
            if resp.lower().startswith("error"):
                raise RuntimeError(f"GRBL error on '{clean}': {resp}")
            if resp.startswith("ALARM"):
                raise RuntimeError(f"GRBL alarm on '{clean}': {resp}")
            lines.append(resp)
        raise TimeoutError(f"Timed out waiting for GRBL 'ok' after '{clean}'")

    def query_status(self) -> str:
        self.write_raw(b"?")
        deadline = time.monotonic() + 1.5
        while time.monotonic() < deadline:
            resp = self._readline()
            if resp.startswith("<"):
                return resp
        return ""

    def wait_idle(self, timeout: float = 60.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            st = self.query_status()
            if st.startswith("<Idle"):
                return
            time.sleep(0.15)

    def emergency_stop_and_lift(self, current_z: float, z_up: float = 0.0, z_speed: int = 3000) -> None:
        """Safe Ctrl+C handler: Feed Hold -> wait Hold -> Soft Reset -> unlock -> relative Z lift."""
        print("\n[!] Emergency stop triggered — holding motion and lifting pen...", file=sys.stderr)
        try:
            # 1. Decelerate smoothly without losing steps
            self.write_raw(b"!")
            hold_deadline = time.monotonic() + 1.2
            while time.monotonic() < hold_deadline:
                st = self.query_status()
                if "Hold:0" in st or "Idle" in st:
                    break
                time.sleep(0.1)

            # 2. Soft-reset (0x18) flushes remaining queued XY moves in GRBL planner
            self.write_raw(b"\x18")
            time.sleep(0.5)
            # Drain startup banner
            for _ in range(10):
                if not self._readline():
                    break

            # 3. Clear any alarm state
            try:
                self.send_command("$X", read_timeout=2.0)
            except Exception:
                pass

            # 4. Lift pen using RELATIVE Z move (safe even though 0x18 cleared G92!)
            lift_delta = z_up - current_z
            if lift_delta < -0.05:
                self.send_command(f"G91 G1 Z{lift_delta:.3f} F{int(z_speed)}", read_timeout=5.0)
                self.send_command("G90", read_timeout=2.0)
            print("[!] Pen lifted safely. Re-zero (G92) before starting a new plot.", file=sys.stderr)
        except Exception as exc:
            print(f"[!] Warning during emergency lift: {exc}", file=sys.stderr)

    def stream_lines(
        self,
        lines: List[str],
        *,
        z_up: float = 0.0,
        z_speed: int = 5000,
        single_step: bool = False,
        show_progress: bool = True,
    ) -> None:
        """Stream G-code using GRBL character-counting protocol (100-byte RX window) or single-step."""
        total = len(lines)
        if total == 0:
            return

        sent_lengths: deque[int] = deque()
        in_flight_bytes = 0
        acked = 0
        idx = 0
        current_z = z_up
        start_t = time.monotonic()

        try:
            while acked < total:
                # Fill GRBL's RX buffer up to rx_buffer_size (or 1 line in single_step mode)
                while idx < total:
                    cmd = lines[idx]
                    pkt = (cmd + "\n").encode("ascii")
                    pkt_len = len(pkt)
                    can_send = (
                        (len(sent_lengths) == 0)
                        if single_step
                        else (in_flight_bytes + pkt_len <= self.rx_buffer_size or len(sent_lengths) == 0)
                    )
                    if not can_send:
                        break

                    # Track Z height so Ctrl+C knows how far to lift relatively
                    m = re.search(r"[Zz](-?\d+(?:\.\d+)?)", cmd)
                    if m and not cmd.upper().startswith("G92"):
                        current_z = float(m.group(1))

                    self.write_raw(pkt)
                    sent_lengths.append(pkt_len)
                    in_flight_bytes += pkt_len
                    idx += 1

                # Wait for at least one response line
                resp = self._readline()
                if not resp:
                    continue
                low = resp.lower()
                if low == "ok":
                    if sent_lengths:
                        in_flight_bytes -= sent_lengths.popleft()
                    acked += 1
                    if show_progress and (acked == total or acked % 10 == 0):
                        _print_progress(acked, total, time.monotonic() - start_t)
                elif low.startswith("error"):
                    raise RuntimeError(f"GRBL reported '{resp}' near line {acked + 1}")
                elif resp.startswith("ALARM"):
                    raise RuntimeError(f"GRBL reported '{resp}' near line {acked + 1}")
                # Ignore informational lines like [MSG:...]

            # Wait until GRBL finishes physically executing its motion planner buffer
            self.wait_idle(timeout=120.0)
            if show_progress:
                print()  # newline after progress bar
        except KeyboardInterrupt:
            self.emergency_stop_and_lift(current_z=current_z, z_up=z_up, z_speed=z_speed)
            raise


def _print_progress(done: int, total: int, elapsed: float) -> None:
    pct = (done / total) * 100.0
    width = 28
    filled = int(width * done / total)
    bar = "#" * filled + "-" * (width - filled)
    eta = (elapsed / done) * (total - done) if done > 0 else 0.0
    sys.stdout.write(
        f"\r[{bar}] {pct:5.1f}% | {done}/{total} lines | elapsed {_fmt_time(elapsed)} | ETA {_fmt_time(eta)}  "
    )
    sys.stdout.flush()


def _fmt_time(sec: float) -> str:
    sec_i = max(0, int(round(sec)))
    m, s = divmod(sec_i, 60)
    h, m = divmod(m, 60)
    if h:
        return f"{h:d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="paxiecli",
        description="GRBL 1.1 CLI controller for PaxieBot (4-motor stepper-Z plotter)",
    )
    p.add_argument("-f", "--config", help="Path to paxiebot_conf.py (optional)")
    p.add_argument("-p", "--port", help="Serial port (e.g., COM6, /dev/ttyUSB0, or 'auto')")
    p.add_argument("-b", "--baud", type=int, help="Baud rate (default: 115200)")

    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("ports", help="List available serial COM ports")
    sub.add_parser("info", help="Query GRBL version ($I), live status (?), and EEPROM settings ($$)")
    sub.add_parser("pen-up", help="Lift pen to z_up (default Z0.0)")
    p_pd = sub.add_parser("pen-down", help="Lower pen to z_down and hold via GRBL G4 dwell")
    p_pd.add_argument("--z-down", type=float, help="Pen-down Z height in mm (default from config)")
    p_pd.add_argument("--hold", type=float, default=3.0, help="Seconds to hold pen down before releasing (default: 3.0)")

    p_cyc = sub.add_parser("cycle", help="Test pen lift: lower pen, hold via G4 dwell, raise pen")
    p_cyc.add_argument("--z-down", type=float, help="Pen-down Z height in mm")
    p_cyc.add_argument("--hold", type=float, default=1.5, help="Seconds to hold pen down (default: 1.5)")

    sub.add_parser("zero", help="Set current position as work origin (G92 X0.0 Y0.0 Z0)")
    sub.add_parser("go-home", help="Lift pen and return to work origin (X0 Y0)")
    sub.add_parser("home", help="Run hardware homing cycle ($H) if limit switches are installed")
    sub.add_parser("unlock", help="Clear GRBL alarm lock ($X)")
    sub.add_parser("sleep", help="Lift pen and put GRBL motors to sleep ($SLP)")
    sub.add_parser("reset", aliases=["wake"], help="Soft-reset (0x18) and unlock ($X) GRBL to wake from hold/alarm/sleep")

    p_jog = sub.add_parser("jog", help="Relative jog in mm (e.g., jog --dx 10 --dy 10)")
    p_jog.add_argument("--dx", type=float, default=0.0, help="Relative machine X move in mm (positive = right, negative = left)")
    p_jog.add_argument("--dy", type=float, default=0.0, help="Relative machine Y move in mm (positive = down, negative = up)")
    p_jog.add_argument("--dz", type=float, default=0.0, help="Relative machine Z move in mm (positive = pen down)")
    p_jog.add_argument("--speed", type=float, default=2000.0, help="Jog speed in mm/min (default: 2000)")

    p_prev = sub.add_parser("preview", help="Offline G-code bounds & time estimate (no plotter required)")
    p_prev.add_argument("file", help="Path to .gcode file")

    p_box = sub.add_parser("box", help="Air-trace the G-code bounding box with pen UP to check alignment")
    p_box.add_argument("file", help="Path to .gcode file")
    p_box.add_argument("--no-zero", action="store_true", help="Do not send G92 X0 Y0 Z0 before tracing")
    p_box.add_argument("--speed", type=float, default=4000.0, help="Trace speed in mm/min (default: 4000)")

    p_plot = sub.add_parser("plot", help="Stream a .gcode file to PaxieBot")
    p_plot.add_argument("file", help="Path to .gcode file")
    p_plot.add_argument("--dry-run", action="store_true", help="Keep pen UP (Z=z_up) for the entire plot")
    p_plot.add_argument("--z-down", type=float, help="Override pen-down Z depth in mm (e.g. 2.4 or 2.8)")
    p_plot.add_argument("--no-zero", action="store_true", help="Skip G92 X0 Y0 Z0 (use for Layer 2+ multi-pen)")
    p_plot.add_argument("--single-step", action="store_true", help="Send one line per 'ok' instead of 100B buffer")

    return p


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    cfg = load_config_file(args.config)
    if args.port:
        cfg["port"] = args.port
    if args.baud:
        cfg["baud"] = args.baud

    if args.cmd == "ports":
        ports = list_serial_ports()
        if not ports:
            print("No serial ports found.")
            return 0
        for dev, desc, hwid in ports:
            marker = "  <-- CH340 (likely PaxieBot)" if ("CH340" in desc.upper() or "1A86:7523" in hwid.upper()) else ""
            print(f"{dev:8s} | {desc} | {hwid}{marker}")
        return 0

    if args.cmd == "preview":
        raw = pathlib.Path(args.file).read_text(encoding="utf-8").splitlines()
        st = parse_gcode_stats(raw)
        print(f"File:        {args.file}")
        print(f"Commands:    {st['cmd_lines']} lines | {st['strokes']} strokes | {st['z_moves']} Z moves")
        print(f"Machine X:   [{st['min_x']:.2f}, {st['max_x']:.2f}] mm  (width  ~ {st['page_w_mm']:.2f} mm)")
        print(f"Machine Y:   [{st['min_y']:.2f}, {st['max_y']:.2f}] mm  (height ~ {st['page_h_mm']:.2f} mm)")
        print(f"Machine Z:   [{st['min_z']:.2f}, {st['max_z']:.2f}] mm")
        print(f"Draw length: {st['draw_mm'] / 1000.0:.2f} m | Travel: {st['travel_mm'] / 1000.0:.2f} m")
        print(f"Est. time:   {_fmt_time(st['est_seconds'])} (nominal, excludes corner accel)")
        return 0

    port = auto_detect_port(cfg["port"])
    baud = int(cfg["baud"])
    z_up = float(cfg["z_up"])
    z_down = float(getattr(args, "z_down", None) if getattr(args, "z_down", None) is not None else cfg["z_down"])
    z_speed = int(cfg["z_speed"])

    with GrblConnection(port, baud=baud, rx_buffer_size=int(cfg["rx_buffer_size"])) as grbl:
        if grbl.banner:
            print(f"Connected {port} @ {baud}: {grbl.banner}")
        else:
            print(f"Connected {port} @ {baud}")

        if args.cmd == "info":
            print("Status:   ", grbl.query_status() or "(no status response)")
            build = grbl.send_command("$I")
            for b in build:
                print("Build:    ", b)
            print("--- GRBL EEPROM ($$) ---")
            for row in grbl.send_command("$$"):
                print(" ", row)
            return 0

        if args.cmd == "unlock":
            grbl.send_command("$X")
            print("Unlocked ($X).")
            return 0

        if args.cmd == "zero":
            grbl.send_command("G92 X0.0 Y0.0 Z0")
            print("Work origin set: G92 X0.0 Y0.0 Z0")
            return 0

        if args.cmd == "pen-up":
            grbl.send_command(f"G1G90 Z{z_up:.3f}F{z_speed}")
            grbl.wait_idle()
            print(f"Pen UP (Z={z_up:.3f} mm).")
            return 0

        if args.cmd == "pen-down":
            hold_s = max(0.1, float(args.hold))
            print(f"Pen DOWN (Z={z_down:.2f} mm), holding energized for {hold_s:.1f} s (G4 dwell)...")
            grbl.send_command("G92 Z0")
            grbl.send_command(f"G1G90 Z{z_down:.3f}F{z_speed}")
            grbl.send_command(f"G4 P{hold_s:.2f}", read_timeout=hold_s + 10.0)
            grbl.wait_idle(timeout=hold_s + 10.0)
            print("Hold complete (motors relaxed after $1 idle delay).")
            return 0

        if args.cmd == "cycle":
            hold_s = max(0.1, float(args.hold))
            print(f"Cycling pen: Z{z_up:.2f} -> Z{z_down:.2f} (hold {hold_s:.1f} s) -> Z{z_up:.2f} ...")
            grbl.send_command("G92 Z0")
            grbl.send_command(f"G1G90 Z{z_down:.3f}F{z_speed}")
            grbl.send_command(f"G4 P{hold_s:.2f}", read_timeout=hold_s + 10.0)
            grbl.send_command(f"G1G90 Z{z_up:.3f}F{z_speed}")
            grbl.wait_idle(timeout=hold_s + 10.0)
            print("Cycle complete.")
            return 0

        if args.cmd == "go-home":
            grbl.send_command(f"G1G90 Z{z_up:.3f}F{z_speed}")
            grbl.send_command("G90G0 X0Y0")
            grbl.wait_idle()
            print("Returned to work origin (X0 Y0).")
            return 0

        if args.cmd == "home":
            print("Running hardware homing ($H)...")
            grbl.send_command("$H", read_timeout=60.0)
            print("Homing complete.")
            return 0

        if args.cmd == "sleep":
            grbl.send_command(f"G1G90 Z{z_up:.3f}F{z_speed}")
            grbl.wait_idle()
            grbl.send_command("$SLP")
            print("Motors sleeping ($SLP). Run 'paxiecli.py reset' (or 'wake') to wake up.")
            return 0

        if args.cmd in ("reset", "wake"):
            grbl.write_raw(b"\x18")
            time.sleep(0.6)
            for _ in range(10):
                if not grbl._readline():
                    break
            try:
                grbl.send_command("$X", read_timeout=2.0)
            except Exception:
                pass
            print(f"Reset & unlocked. Status: {grbl.query_status() or '(ready)'}")
            return 0

        if args.cmd == "jog":
            cmd = f"$J=G21G91 X{args.dx:.3f}Y{args.dy:.3f}Z{args.dz:.3f}F{args.speed:.0f}"
            grbl.send_command(cmd)
            grbl.wait_idle()
            print(f"Jogged: {cmd} | Status: {grbl.query_status()}")
            return 0

        if args.cmd == "box":
            raw = pathlib.Path(args.file).read_text(encoding="utf-8").splitlines()
            st = parse_gcode_stats(raw)
            print(
                f"Air-tracing box: X=[{st['min_x']:.2f}, {st['max_x']:.2f}] mm, "
                f"Y=[{st['min_y']:.2f}, {st['max_y']:.2f}] mm (pen UP at Z={z_up:.2f})"
            )
            box_lines = []
            if not args.no_zero:
                box_lines.append("G92 X0.0 Y0.0 Z0")
            box_lines.extend([
                "G21",
                "G90",
                f"G1G90 Z{z_up:.3f}F{z_speed}",
                f"G0 X{st['min_x']:.3f}Y{st['min_y']:.3f}F{args.speed:.0f}",
                f"G1 X{st['max_x']:.3f}Y{st['min_y']:.3f}F{args.speed:.0f}",
                f"G1 X{st['max_x']:.3f}Y{st['max_y']:.3f}F{args.speed:.0f}",
                f"G1 X{st['min_x']:.3f}Y{st['max_y']:.3f}F{args.speed:.0f}",
                f"G1 X{st['min_x']:.3f}Y{st['min_y']:.3f}F{args.speed:.0f}",
                "G90G0 X0Y0",
            ])
            grbl.stream_lines(box_lines, z_up=z_up, z_speed=z_speed, single_step=True, show_progress=False)
            print("Bounding-box trace complete.")
            return 0

        if args.cmd == "plot":
            raw = pathlib.Path(args.file).read_text(encoding="utf-8").splitlines()
            lines = preprocess_gcode(
                raw,
                dry_run=args.dry_run,
                z_up=z_up,
                z_down_override=z_down,
                no_zero=args.no_zero,
            )
            st = parse_gcode_stats(lines)
            mode_tag = "DRY-RUN (pen UP)" if args.dry_run else f"LIVE PLOT (Z down={z_down:.2f} mm)"
            print(
                f"{mode_tag} | {st['cmd_lines']} lines | {st['strokes']} strokes | "
                f"X=[{st['min_x']:.1f},{st['max_x']:.1f}] Y=[{st['min_y']:.1f},{st['max_y']:.1f}] | "
                f"est {_fmt_time(st['est_seconds'])}"
            )
            t0 = time.monotonic()
            try:
                grbl.stream_lines(
                    lines,
                    z_up=z_up,
                    z_speed=z_speed,
                    single_step=args.single_step,
                    show_progress=True,
                )
            except KeyboardInterrupt:
                return 130
            print(f"Plot complete in {_fmt_time(time.monotonic() - t0)}.")
            return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
