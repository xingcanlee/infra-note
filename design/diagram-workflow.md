# 图表选型与制作工作流（infra-note）

新增或修改全站图表前先读本文。全站统一采用 **Pele（Mermaid）+ 单源 `.drawio` / `.excalidraw` + 交互图解 `<InteractiveFigure>`**，不维护任何 Python 绘图生成框架；每张新增或修改的静态图必须导出真实 PNG 目视确认无重叠。

---

## 1. 四选一路由决策标准

先选工具再动笔，**严禁把简单流程图硬塞进手动坐标 XML**：

| 图表类型                                                                      | 首选工具               | 产物形式                          | 说明                                                                                                                                                                         |
| :---------------------------------------------------------------------------- | :--------------------- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 流程、状态机（`stateDiagram-v2`）、类图（`classDiagram`）、时序图、排障决策树 | **Pele（Mermaid）**    | `.mdx` 内联 ` ```mermaid ` 代码块 | 自动布局、零坐标心算、不限节点数；构建期转主题化 SVG，支持宽图横向滚动；**纯控制流/状态转换/类层次严禁画成 `.drawio` 文字套壳**                                              |
| LLM 论文级结构图、硬件泳道、矩阵/掩码网格、等比时间线、频谱图、坐标系         | **单源 `.drawio`**     | `.drawio` + `.wisp.svg`           | 直接写未压缩 XML 或在 Draw.io 桌面端配合 `wisp-drawio-library.xml` 拖拽编辑，再跑 `pnpm diagram lint --fix` 吸附配色与网格；重复格子可用一次性临时脚本算坐标，用完即删不入库 |
| 局部直觉对照、`<= 3` 跳指针映射、比特位宽对照                                 | **单源 `.excalidraw`** | `.excalidraw` + `.wisp.svg`       | 通过 `wisp_diagram.py new` 由骨架生成一次后以 `.excalidraw` 为准                                                                                                             |
| 矩阵演化、连续参数探索、内存网格布局、有状态时序微实验                        | **交互图解**           | 文章私有 `interactive/*.tsx`      | **宁缺毋滥**：纯静态流程/拓扑一律用 `.drawio` 或 Mermaid；交互图统一以 `InteractiveFigure` + `<SvgStage>` 画布优先实现                                                       |

---

## 2. Pele（Mermaid）写作规范

站点开启 `mermaid.adaptive`。窄屏主标签以 14–16px 为宜，辅助文字至少 12px。先试紧凑换行，仍然超宽的时序图和类图可以切换到消息顺序及类关系。涉及并行泳道、回环或必须同时比较各分支的图，保留原图，必要时在围栏语言名后标 `layout="original"`。条件齐全且无汇合的决策树可标 `layout="branches"`，按路径展开。放大和打印保留原始 SVG。

验收时检查 320、375、430px 和桌面。核对分支、消息方向、类关系和成员，展开长标识符，切换原图和灯箱，检查图注位于图下方。不要用强制缩小字号消除横滚。

在 `.mdx` 中直接嵌入代码块，构建期由 `remark-pele` 转为内联主题化 SVG：

````mdx
```mermaid caption="图 N：一句话说明图中的因果或结构对照"
flowchart TB
  subgraph A["分组名称"]
    direction LR
    N1["节点一（简短说明）"] --> N2["节点二"]
  end
```
````

约束：

- **不设节点数上限**：遇到复杂调度主干（如 `schedule()`、`update_from_output()`）、生命周期状态机（`stateDiagram-v2`）或数据模型（`classDiagram`）时完整画出所有关键分支与状态转换，避免人为砍掉分支；优先纵向（`TB`）或清晰分组，`astro-wisp` 原生支持超宽图缩放与横向滚动；
- 节点与子图标签一律使用双引号包裹 `N1["..."]`；
- **公式划界**：数学符号与公式在节点/边标签内统一使用 `$$...$$`（如 `A["闪电索引器 $$I_{t,s}$$"]`），禁止裸写带花括号的 TeX 下上标（如 `I_{t,s}`、`H_{L/2}`）；纯代码/API 标识符保持普通文本；
- **禁止**手写 `style`、`classDef`、`%%{init}%%` 颜色覆盖；
- 遵守全站文风（无连用感叹号 `!!`/`！！`、无直角引号 `「」『』`、不将算子统称为“内核”）。

---

## 3. Draw.io 论文配图美学规范

所有静态 `.drawio` 遵循以下 6 条准则（参考 `src/content/posts/deepseek/08-engram/` 标杆图与 `wisp-drawio-library.xml` 元件库）：

1. **画布上下限与纵向扩容**：draw.io 画布推荐宽 `640–720px`（`lint` 上限 `760px`，随宽屏 `45rem / 48rem` 栏宽按比例舒展），节点位置对齐 `8px` 网格；**高度没有上限**（推荐 `320–760px`），禁止为了迁就单屏高度而压扁节点或硬塞“二合一”大图，复杂流程拆成两张独立小图。跨区连线走干净外侧走廊，不穿过第三个节点或分组标题栏；正交折线默认使用 `edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=10;`（相邻节点间距 `<= 20px` 的紧凑连接用 `jettySize=6`，避免 `jettySize=auto` 在 `< 40px` 间隙中产生回折倒钩）。
   - 正交连线最后一段应垂直进入目标边。左右入口对齐锚点的 y，上下入口对齐锚点的 x。允许折点落在半格或小数坐标。例如节点 `y=168, height=40` 的左侧中点在 `y=188`，取 `192` 会多出 4px 竖段，箭尖转向。重新构建后检查 SVG 箭尖方向。
   - 用图下题注标明整图名称，图内保留分区名、参数和必要的阅读提示。不要把题注重复放在画布顶部。
2. **字号层级、内边距与 MathJax 缩放**：核心节点、分组标题与主体标签统一用 `12px`（不再使用 `11px` 充当主标签，仅极端窄条注释允许 `11px`）；常规节点使用 `spacing=6`（分组标题 `spacingTop=8`），单行节点最低 `32px`（推荐 `36–40px`），双行卡片 `56–64px`，禁用 `16px`/`24px` 扁框放文字。站点通过 `src/styles/custom.css` 与 `wisp-diagram` 导出器对 `.wisp-diagram-body mjx-container` 设 `font-size: 0.85em`，抵消 Inter 超高 x-height（`0.545em`）相对于 MathJax SVG `ex` 基准（`0.442em`）造成的 `+23%` 视觉放大。
3. **中性底框 + 最多 3 种语义色**：外层分组容器优先中性灰淡底（`#f4f4f2` / `#e2e2dd`）或单一主色淡底，每图非 slate 色调 `<= 3` 种；重点输出靠加粗描边（`strokeWidth=2`）或虚线区分。
4. **几何编码信息，拒绝“文字套壳 `.drawio`”与大段文字框**：只对真正依赖二维空间位置、内存条带切分、矩阵网格或等比时间线的机制画 `.drawio`，善用梯形投影（`shape=trapezoid`）、算子圆（`orEllipse` ⊕ / `sumEllipse` ⊗ / `ellipse` ·）、圆柱存储（`shape=datastore`）、菱形路由（`shape=rhombus`）、叠卡（`opacity=50` 偏移 `+8,-8`）、紧凑 `16×16` 微缩矩阵块、一维/二维内存条带等直接表达张量切分、维度变化与算子作用。画显存、KV 块、页表或流式计算时，必须画出具体槽位、硬件边界框（如 `HBM` 虚线域 vs `片上 SRAM` 实线域）与单通道迭代循环，严禁把逐块流式载入画成多条并行箭头同时塞入。图内禁用 `占`/`闲`/`4 tok` 等截断缩写，优先用斜线纹理、虚线框与统一图例表达状态；每个框尽量控制在 **3–6 词短标牌**，严禁把纯文字控制流或卡片列表塞进 `.drawio`（这类图一律改用 Mermaid）。算子圆全站统一 **`32×32`**（`strokeWidth=1.25`），`orEllipse` / `sumEllipse` 留空文本；点积/Hadamard 在单圆内仅写圆点（禁止 `\(\odot\)` 套圆），求和圆用 `\(\Sigma\)`（禁止 `\(\sum\)` 因下沉留白偏上）；相邻卡片高度取 16 的倍数以保证 `8px` 网格精确居中。
5. **公式与模块名划界**：含 `\(...\)` MathJax 公式的页面设置 `math="1"`；公式不自动换行，框宽预留余量。
6. **避让连线标签**：节点间距 `< 64px` 或长直角边标签优先拆成独立 `text` 标签摆在留白侧边，禁止把标签压在水平/垂直线中间或与箭头头部重合。
7. **禁止横向花括号**：`shape=curlyBracket` 仅用于左右竖向标注；上下横向分组改用虚线横条或分组标题。

---

## 4. 新增或修改静态图的标准 4 步流程

1. **直接创建/编辑单源 `.drawio`**
   - 在 Draw.io 桌面端导入 `node_modules/astro-wisp/skills/wisp-diagram/assets/wisp-drawio-library.xml` 作画（保存前在 File → Properties 取消勾选 Compressed），或直接编辑未压缩 `.drawio` XML；
   - 运行修复命令自动吸附调色板、去阴影渐变与格式规范：
     ```bash
     pnpm diagram lint path/to/diagram.drawio --fix
     ```
2. **构建 SVG 并同步清单**
   ```bash
   pnpm diagram build
   pnpm diagram lint --strict
   ```
   确认 `0 error(s), 0 warning(s)` 且 `diagrams.manifest.json` 无孤儿记录。
3. **导出明暗 PNG 实图目视验收（必做）**
   `lint --strict` 只检查颜色、字号、网格与总宽，**不检测文字重叠或箭头穿盒**。每次改图必须导出明暗双主题 PNG 到系统临时目录逐张确认：
   ```bash
   W="node_modules/astro-wisp/skills/wisp-diagram/scripts/wisp_diagram.py"
   uv run $W export src/content/posts/<path>/diagrams/<name>.wisp.svg --theme light -o "$TEMP/<name>.light.png"
   uv run $W export src/content/posts/<path>/diagrams/<name>.wisp.svg --theme dark  -o "$TEMP/<name>.dark.png"
   ```
   检查组标题不被压住、文字不折行溢出、箭头不穿盒且精准命中目标行或槽位、`math="1"` 下 `\(...\)` 公式已正常渲染（无原始 TeX 字符泄漏）、暗色模式对比清晰。临时 PNG 不提交进仓库。
4. **文章引用与全仓门禁**
   - `.mdx` 中引用源文件：`![结论导向 alt 描述](./diagrams/<name>.drawio '图 N：图注')`；
   - 运行最终门禁：
     ```bash
     pnpm format
     pnpm check
     uv run node_modules/astro-wisp/skills/wisp-writer/scripts/check_post.py --all --strict
     pnpm build
     ```

---

## 5. 交互图解画布优先指南

全站交互图统一基于 `src/interactive/kit/`（同步抽离自 `astro-wisp/interactive`），通过 `--wisp-*` 语义令牌兼顾物理直觉与明暗双主题适配。严禁在组件内硬编码 `#hex` 色值，纯静态架构总览交给 `.drawio` 或 Mermaid，交互图遵循以下原则而非单一写死模板：

1. **画布优先，留白与真 LaTeX**：
   - 使用 `InteractiveFigure` + `SvgStage`（默认 `viewBox="0 0 700 H"`，紧凑高度 `280–420`）为主舞台，用空间对齐、连线流动（`FlowPath`）、斜线纹理（`hatch`）与等比尺（`VisualBar`）直接表达内存搬运、矩阵切分、环状通信或流水线空泡；在正文实际宽度下确认标注、箭头和点击区域互不遮挡，拒绝在画布内画装饰大灰框、详情卡片或底部 `StatStrip` 复读机。
   - 图内数学变量、下标、矩阵符号与算式一律用 `<SvgTex>` 渲染真 LaTeX，纯代码/硬件标识符保留等宽 `<text>`；同一核心指标在图内只出现一次，1–2 句动态解读放在下方说明区。

2. **交互形式按内容本质匹配**：
   - **连续壁钟/并发重叠时序**：仅在真正涉及连续时间进度、空泡占比或跨轨对比时使用 `useTimeline` + `SvgScrubber` + `TimelineControls`。
   - **离散步进与因果演化**：用精简模式/步进按钮与画布直接交互，避免把离散步骤强行塞进时间轴。
   - **悬停/点击连线追踪**：利用 `InteractiveCell` 让线程、token、块表槽位、矩阵格支持指针悬停/点击，即时高亮映射连线与对端物理地址。
   - **代码↔显存同步改写**：需要对照 Kernel 优化或访存写法时，用 `MiniCodePanel` 在画布侧展示 3–6 行精简伪代码，随模式切换或执行步进同步高亮/改写。
   - **几何与连续曲线**：涉及 2D 旋转向量或对数 Roofline/收敛曲线时，自由组合 `MafsCanvas`、`PlotChart` 或直接内联精确 SVG 曲线。

3. **统一物理色彩心智与安全底线**：
   - 默认以 `active`/`activation`（蓝/青）表达显存、缓存与数据搬运，以 `highlight`/`done`（赭/绿）表达算力执行与有效命中，以 `error` + `hatch` 表达空泡、冲突、碎片或屏蔽区域（每图非中性色 `<= 3` 种）。
   - 仅使用 `--wisp-*` 语义令牌，零 `#hex`、零渐变、零阴影、零毛玻璃；遵循 `@media (prefers-reduced-motion: reduce)`；SSR 首帧必须停留在有信息量的典型状态（避免空白第 0 帧）。

### 5.1 交互验收

- 文章专用组件放在章节的 `interactive/`。同系列共享逻辑放在系列的 `interactive/`，全站组件放在 `src/interactive/kit/`。从 MDX 导入并使用 `client:visible`。保留可读的首帧。
- 将实际组件登记到 `src/interactive/__tests__/interactive.test.ts` 的 `ALL_INTERACTIVE`。测试按模块导出对象核对挂载和登记，导入别名、多个页面复用、目录入口均只登记一次。数据测试需验证状态转移、边界和最终结果。纯 HTML 图按实际图元验证。
- 播放型图要验证重播、暂停、继续和画面变化，解释文字与当前帧一致。离散步进图检查首尾与回退，参数探索图改变输入后检查结果。只对有相应能力的组件做这些断言。
- 在 `tests/e2e/interactive.spec.ts` 补充行为回归。构建后运行 `pnpm test:e2e`，覆盖桌面与手机宽度。滚到图前等待浏览器激活，使用可控时钟检查暂停和减少动态效果时的静止状态，保留手动操作。检查可见槽位或计算结果，不能只检查按钮或 DOM 存在。
- 代表场景包括第 02 篇改变预算、第 03 篇重播观察槽位写入、第 05 篇修改前缀。其他图按风险添加场景。静态图仍需明暗主题目视验收。
