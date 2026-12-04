# 拆色方案 1：CMYK 四色通道拆色与纯矢量雕刻引擎实测指南

> 遵循仓库 **Method in the Cloud, Data at Local** 架构规范：本文档记录 CMYK 分色算法原理、参数标定、量化实测数据与 Inkscape 绘图仪实操指南；所有实验图像与导出的 SVG 均存放在外部 `DATA_ROOT`（默认 `/home/antigravity/pen_ink_references/outputs/cmyk_study/`）。

## 1. 核心架构：四色灰度通道复用现有雕刻引擎

将输入 RGB 彩图经参数化分色器 `separateRgbToCmyk()`（见 `web/engraving_core.js`）拆分为 4 张标定灰度通道（`255 = 纯白无墨`，`0 = 100% 满墨`），再分别送入现有纯矢量固定笔宽引擎 `generateEngraving()`：

1. **GCR 黑版置换 + 低起黑点 + 极微墨量截断**：
   - 计算灰分量 `g = min(1 - R, 1 - G, 1 - B)`；
   - 当 `g > kStart`（默认 `0.05`）时，按 `K = gcr * ((g - kStart) / (1 - kStart)) ^ kGamma`（默认 `gcr = 0.85, kGamma = 1.12`）生成黑版；
   - 从 C/M/Y 中减去 `0.95 * K`，再乘以各色墨量校正系数（默认 `Y = 1.12, C = 1.00, M = 1.00, K = 0.90`）；
   - 将低于 `minInkCutoff = 0.06` 的极微残留墨量清零，彻底消除白背景浅灰投影上的“彩虹边”。
2. **经典防龟纹网角（Moiré-Free Screen Angles）与绘笔顺序**：
   - **1 - Yellow (`Y`)**：`0°`（最先落笔，避免深色墨水污染黄色笔头）
   - **2 - Cyan (`C`)**：`15°`
   - **3 - Magenta (`M`)**：`75°`
   - **4 - Black (`K`)**：`45°`（最后落笔，收紧素描骨架与核心暗部）
3. **专用网角玫瑰纹模式（`rosette_dedicated`，推荐）**：
   - 每个通道沿自身专用网角做 `4p → 2p → 1p` 渐进倍频疏密排线，仅在单色极高饱和区（墨量 `> 74%`）补充少量辅助交叉线。
   - 多色混色区（`C+Y` 绿、`C+M` 蓝、`M+Y` 红）依靠不同通道自带的角度差自然形成清透的光学菱形玫瑰纹，避免 8–12 个方向叠加造成的暗部泥泞与渗墨。
4. **Inkscape 多图层导出与套准十字线**：
   - `buildCmykInkscapeSvg()` 支持导出 **4 色合一 Inkscape 分层 SVG**（按 `Y → C → M → K` 顺序编号）或 **4 份独立单通道 SVG**，并自动在 `layer-0-registration` 层生成四角套准十字线。

## 2. 实测对比数据（主体宽 `110 mm`，画幅 `122 × 171.5 mm`，笔宽 `0.20 mm`）

| 实验方案 | 网角策略 | GCR | 总路径数 | 总落笔行程 | 空行程 | `Y / C / M / K` 落笔行程 (m) | 结论 |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| `01_cmyk_rosette_wavy` | 专用网角 + 钞票波浪 | `85%` | 9,761 | **36.50 m** | 15.73 m | `15.07 / 5.36 / 8.73 / 7.34` | **推荐默认**：色彩清透、雕版质感最佳 |
| `02_cmyk_rosette_tonal` | 专用网角 + 直线倍频 | `85%` | 9,494 | **35.72 m** | 15.05 m | `14.73 / 5.28 / 8.55 / 7.16` | 现代版画直线风格，SVG 体积最小 |
| `03_cmyk_full_crosshatch` | 全通道 4 层交叉排线 | `85%` | 11,363 | 41.27 m | 19.87 m | `18.71 / 5.26 / 9.17 / 8.13` | 暗部偏闷，空行程增加 26% |
| `04_cmyk_no_gcr_ablation` | 专用网角（关闭 GCR） | `0%` | 15,381 | **62.69 m** | 18.56 m | `25.81 / 17.00 / 19.88 / 0.00` | 总墨量暴涨 **+72%**，暗部浑浊发褐 |

## 3. CLI 批处理复现命令

```bash
# 运行完整 4 组 CMYK 对比实验（输出至外部 DATA_ROOT）
python3 src/engraving_lab/run_cmyk_study.py \
  --input ~/pen_ink_references/subjects/cmyk_still_life.jpg \
  --out-dir ~/pen_ink_references/outputs/cmyk_study \
  --width-mm 110
```

## 4. 单文件合一 4 层 SVG 免校准实操（Inkscape / AxiDraw / PaxieBot）

**默认导出即为合并后的单一 4 层 Inkscape SVG**（共享同一个毫米级 `viewBox` 与左上角 `(0, 0)` 原点，**无需后期对齐校准位置**）。四色图层按物理落笔顺序精确排布为：
- **图层 `1`**：`1 - Yellow (Y · 0°)`
- **图层 `2`**：`2 - Cyan (C · 15°)`
- **图层 `3`**：`3 - Magenta (M · 75°)`
- **图层 `4`**：`4 - Black (K · 45°)`

*(若手动勾选附加四角套准参考线，它会带 `%` 前缀排在图层 4 之后：`% Registration Marks`，不会顶掉 `vpype` 的 1–4 层序号，且 AxiDraw 会自动跳过带 `%` 的参考层。)*

### 方式 A：Inkscape 图形界面（AxiDraw 插件）
1. 直接在 Inkscape 中打开合一 SVG，纸张用美纹纸胶带固定后**全程不动纸**。
2. 在 AxiDraw Control 切换到 **Layers** 标签页，依次只绘制图层 `1`（黄）→ 换青笔画 `2` → 换品红笔画 `3` → 换黑笔画 `4`。

### 方式 B：AxiDraw CLI（`vpype` + `axicli`）
```bat
:: 一次优化整份合一 SVG 并保留 4 个图层
vpype read "artwork_cmyk.svg" -I C:\plotter\prep.vpy write --layer-label "%_name%" C:\plotter\ready_cmyk.svg

:: 按 Y -> C -> M -> K 依次换笔绘制（免重新定位）
axicli -f C:\plotter\axidraw_conf.py -m layers --layer 1 C:\plotter\ready_cmyk.svg
axicli -f C:\plotter\axidraw_conf.py -m layers --layer 2 C:\plotter\ready_cmyk.svg
axicli -f C:\plotter\axidraw_conf.py -m layers --layer 3 C:\plotter\ready_cmyk.svg
axicli -f C:\plotter\axidraw_conf.py -m layers --layer 4 C:\plotter\ready_cmyk.svg
```

### 方式 C：PaxieBot（`vpype ldelete --keep 1..4` + `paxiecli`）
```bat
:: 图层 1 (黄)：含 G92 归零
vpype read "artwork_cmyk.svg" ldelete --keep 1 -I C:\plotter\prep.vpy gwrite -p paxiebot C:\plotter\cmyk_1_Y.gcode
:: 图层 2/3/4 (青/品红/黑)：使用 paxiebot_layer（不含 G92，严格沿用图层 1 原点免校准）
vpype read "artwork_cmyk.svg" ldelete --keep 2 -I C:\plotter\prep.vpy gwrite -p paxiebot_layer C:\plotter\cmyk_2_C.gcode
vpype read "artwork_cmyk.svg" ldelete --keep 3 -I C:\plotter\prep.vpy gwrite -p paxiebot_layer C:\plotter\cmyk_3_M.gcode
vpype read "artwork_cmyk.svg" ldelete --keep 4 -I C:\plotter\prep.vpy gwrite -p paxiebot_layer C:\plotter\cmyk_4_K.gcode
```

*(选笔建议：优先用透明水性染料针管笔，如 Stabilo Point 88 `#44 黄 / #57 青 / #56 品红` + Sakura Micron 005/01 黑，配 `250–300g` 光滑白卡纸。)*
