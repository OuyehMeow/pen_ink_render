# `vpype` 实战使用手册（以 Inkscape 为主绘的绘图仪工作流）

> **定位**：既然你平时主要在 **Inkscape** 中排版、预览与发送绘图（如 AxiDraw Control / Hershey / Plot 插件），那么 `vpype` 不必替代 Inkscape——把它当成进 Inkscape 之前的 **“上机前 3 秒命令行预处理加速器”** 即可！

---

## 一、为什么 Inkscape 用户依然强烈需要 `vpype`？

| 任务 | Inkscape（图形界面） | `vpype`（命令行管道） | 黄金分工 |
| :--- | :--- | :--- | :--- |
| 删掉 `< 0.35 mm` 碎点（防扎纸渗墨） | 几乎无法手工逐个筛选 2 万条路径 | `filter --min-length 0.35mm`（0.2 秒） | 交给 `vpype` |
| 合并首尾紧邻的线段（大幅减少抬笔） | 手工 Join 极慢且易卡死 | `linemerge --tolerance 0.25mm`（0.5 秒） | 交给 `vpype` |
| 全局重排绘图顺序（削减 50%–80% 空行程） | 内置排序较基础 | `linesort`（含两点双向优化，1 秒） | 交给 `vpype` |
| 精确居中到纸张尺寸（如 `4×6in` / `A5` / `A4`） | 需手动改文档属性 + 对齐 | `layout 4x6in` / `layout --landscape a4` | 两者皆可 |
| 局部删线、微调位置、加签名、控制绘图仪下笔 | **绝对主场**，所见即所得 | 不适合手工细修 | **交给 Inkscape** |

**一句话记住核心流水线**：
> **本工坊导出 SVG →（可选）`vpype` 3 秒去碎点/合并/排序 → 打开 Inkscape 检查图层与定位 → 发送给绘图仪！**

---

## 二、安装 `vpype`（3 分钟搞定）

推荐使用 `pipx`（独立隔离环境，不污染系统 Python），也可直接用 `pip`：

### macOS
```bash
brew install pipx
pipx ensurepath
pipx install "vpype[all]"
```

### Windows（PowerShell）
```powershell
python -m pip install --user pipx
python -m pipx ensurepath
# 重开终端后执行：
pipx install "vpype[all]"
```

### Linux / Ubuntu
```bash
sudo apt install pipx
pipx install "vpype[all]"
```

验证安装成功：
```bash
vpype --version
```

---

## 三、核心心智模型：一条从左到右的“水管道”

`vpype` 的命令像接水管一样从左到右依次处理矢量几何：

```text
vpype  read 输入.svg  -->  加工命令1  -->  加工命令2  -->  write 输出.svg
       [读入分层路径]       [去碎点]       [合并/排序]       [写出纯净SVG]
```

> **重要特性**：`vpype` 天生支持 **多图层（Layers）**！从本工坊导出的 SVG 已经内置了 Inkscape 图层标签（`layer-1-primary`、`layer-2-lozenge` 等），`vpype` 默认**保留全部图层结构**，写出后在 Inkscape 的「图层与对象（Layers and Objects）」面板里依然分组清晰。

---

## 四、最高频的 7 个实战配方（直接复制套用）

### 配方 1：上 Inkscape 前的标准“一键体检+加速”（90% 场景用这一条！）
```bash
vpype read input.svg \
  filter --min-length 0.35mm \
  linemerge --tolerance 0.25mm \
  linesort \
  stat \
  write --layer-label "%_name%" plot_ready.svg
```
- `filter --min-length 0.35mm`：剔除小于 `0.35 mm` 的极微碎点，避免针管笔原地狂点把纸扎毛。
- `linemerge --tolerance 0.25mm`：把起止点距离 ≤ `0.25 mm` 的线段接成连续笔画，减少抬笔次数。
- `linesort`：贪心近邻 + 翻转线段方向，极大缩短抬笔空行程（常用参数可加 `--two-opt` 进一步优化）。
- `stat`：在终端打印**落笔总长、抬笔总长、路径总数**，上机前心里有数！
- `--layer-label "%_name%"`：保留原图层名给 Inkscape 识别。

---

### 配方 2：快速查看路径体检报告与预览（不改原文件）
```bash
vpype read input.svg stat show --show-pen-up
```
- `stat`：查看各图层路径数、落笔/抬笔长度（米）、包围盒尺寸（毫米）。
- `show --show-pen-up`：弹出轻量窗口预览矢量图，并高亮红色抬笔空行程（比打开几万条路径的 Inkscape 快 10 倍！）。

---

### 配方 3：精确缩放并居中排版到标准纸张（如 `4×6in` / `5×7in` / `A5` / `A4`）
如果你在网页工坊里已经把主体设成了 `4.25"×5.23"`，现在想把它**原尺寸居中**放到一张 `5"×7"` 或 `A5` 纸上：
```bash
# 不缩放主体，仅把画面居中放到 5x7 英寸画幅内
vpype read input.svg \
  layout --fit-to-margins 0mm --valign center --align center 5x7in \
  write output_5x7in.svg
```
如果你想强制按纸张边距等比缩放到 `4×6 英寸`（四周各留 `8 mm` 白边）：
```bash
vpype read input.svg \
  layout -m 8mm 4x6in \
  write output_4x6in.svg
```
> 横版纸张加 `--landscape`（或 `-l`），例如：`layout -l -m 10mm a4`。

---

### 配方 4：将 4 个加密图层合并成“单支笔连续绘制”或“双笔分层绘制”
- **单支笔一口气画完**（合并所有图层后再全局排序，空行程最短）：
  ```bash
  vpype read input.svg lmove all 1 linesort write single_pen.svg
  ```
- **双笔精绘**（例如：`0.15 mm` 极细笔画第 1+2 层亮灰与中灰，`0.25 mm` 稍粗笔画第 3+4 层深暗部）：
  ```bash
  vpype read input.svg \
    lmove 2 1 \
    lmove 4 3 \
    linesort \
    write --layer-label "pen_%_lid%" two_pens.svg
  ```
  打开 Inkscape 后就会看到清晰的 2 个图层，可分两次换笔绘制！

---

### 配方 5：控制文件体积与曲线平滑度（`linesimplify`）
如果某个 Wavy Screen SVG 节点过多导致 Inkscape 打开略卡，可轻微简化节点（误差肉眼完全不可见）：
```bash
vpype read input.svg linesimplify --tolerance 0.04mm linesort write light.svg
```
> 警告：雕刻细线的 `--tolerance` 不要超过 `0.06 mm`，否则波浪弧度会变折线。

---

### 配方 6：去除完全重合的重复线（`deduplicate` 思路 / 边界裁剪 `crop`）
裁掉不小心超出纸张安全边界的杂线：
```bash
vpype read input.svg crop 5mm 5mm 115mm 138mm write cropped.svg
```

---

### 配方 7：一键批量优化整个文件夹里的全部 SVG
```bash
for f in *.svg; do
  vpype read "$f" filter --min-length 0.30mm linemerge -t 0.25mm linesort write "opt_$f"
done
```

---

## 五、Inkscape 主绘与上机检查清单（配合本工坊 SVG）

当你在 Inkscape 中打开本工坊导出（或经 `vpype` 优化）的 SVG 时，按以下 5 步检查最稳妥：

1. **核对物理尺寸（最重要！）**
   - 打开 `文件 → 文档属性 (Shift+Ctrl+D)`，确认显示单位与页面尺寸为 **`mm`** 且与设定一致（例如 `120.11 × 143.61 mm`）。
   - 选中全部路径检查工具栏顶部 `W` / `H` 数值，确保没有因旧版 Inkscape 90/96 DPI 换算发生缩放偏移。
2. **检查图层与顺序（`图层 → 图层与对象 Shift+Ctrl+L`）**
   - 确认能看到 `1 - Primary`、`2 - Lozenge`、`3 - Core Shadow`、`4 - Deep Occlusion` 四个独立图层。
   - 建议先隐藏第 3、4 层，仅用第 1、2 层试画局部测试笔尖渗墨情况，满意后再打开深暗层补画！
3. **画纸与笔尖物理搭配建议**
   - 主线距 `0.35–0.45 mm`（如 `4"×6"` 精细雕花）：推荐 **0.15–0.20 mm** 防水针管笔（樱花 Micron 003 / 005、红环 Isograph 0.13 / 0.18）+ **250–300g 光滑白卡 / Bristol Smooth**。
   - 主线距 `0.50–0.70 mm`（如 `A5 / A4` 大幅）：推荐 **0.25–0.35 mm** 针管笔（Micron 01 / 02）或极细 EF 钢笔。
4. **AxiDraw / 绘图仪插件推荐参数**
   - 精细雕刻图（多短线、密交叉）建议将 **Pen-down speed 设为 25%–35%**，**Acceleration 设为 Standard**，避免高速急停导致细波浪线抖动。
   - 若使用 `vpype` 已完成 `linesort`，在 AxiDraw Control 的 `Options → Plot Optimization` 中可设为 **None** 或 **Basic**，以免重复耗时重算。
5. **换笔 / 局部加签名技巧**
   - 在 Inkscape 中新建一个名为 `5 - Signature` 的顶层图层，用单线字体（`扩展 → 文本 → Hershey Text`）写上日期与版号，即可用绘图仪一并签字落款！
