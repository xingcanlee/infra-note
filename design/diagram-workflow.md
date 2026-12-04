# 图表选型与制作工作流（infra-note）

新增或修改全站图表前先读本文。全站统一采用 **Pele（Mermaid）+ 单源 `.drawio` / `.excalidraw` + 交互 `<Explainer>`**，不维护任何 Python 绘图生成框架；每张新增或修改的静态图必须导出真实 PNG 目视确认无重叠。

---

## 1. 四选一路由决策标准

先选工具再动笔，**严禁把简单流程图硬塞进手动坐标 XML**：

| 图表类型                                                              | 首选工具               | 产物形式                          | 说明                                                                                                                                                                         |
| :-------------------------------------------------------------------- | :--------------------- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 流程、分层栈、双端对照、状态转换、模块调用、排障决策树                | **Pele（Mermaid）**    | `.mdx` 内联 ` ```mermaid ` 代码块 | 自动布局、零坐标心算；构建期转主题化 SVG                                                                                                                                     |
| LLM 论文级结构图、硬件泳道、矩阵/掩码网格、等比时间线、频谱图、坐标系 | **单源 `.drawio`**     | `.drawio` + `.wisp.svg`           | 直接写未压缩 XML 或在 Draw.io 桌面端配合 `wisp-drawio-library.xml` 拖拽编辑，再跑 `pnpm diagram lint --fix` 吸附配色与网格；重复格子可用一次性临时脚本算坐标，用完即删不入库 |
| 局部直觉对照、`<= 3` 跳指针映射、比特位宽对照                         | **单源 `.excalidraw`** | `.excalidraw` + `.wisp.svg`       | 通过 `wisp_diagram.py new` 由骨架生成一次后以 `.excalidraw` 为准                                                                                                             |
| 矩阵演化、连续参数探索、有状态时序微实验                              | **交互 `<Explainer>`** | 文章私有 `explainers/*.tsx`       | **宁缺毋滥**：架构拓扑/多步数据路径一律用 `.drawio` 或 Mermaid；交互仅保留两层（HTML Grid + `motion/react` + `@number-flow/react` / `mafs` + `@observablehq/plot`）          |

---

## 2. Pele（Mermaid）写作规范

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

- 节点数 `<= 12`，优先纵向（`TB`）或双列并排，保证正文栏内字号清晰；
- 节点与子图标签一律使用双引号包裹 `N1["..."]`；
- **公式划界**：数学符号与公式在节点/边标签内统一使用 `$$...$$`（如 `A["闪电索引器 $$I_{t,s}$$"]`），禁止裸写带花括号的 TeX 下上标（如 `I_{t,s}`、`H_{L/2}`）；纯代码/API 标识符保持普通文本；
- **禁止**手写 `style`、`classDef`、`%%{init}%%` 颜色覆盖；
- 遵守全站文风（无感叹号 `!`/`！`、无直角引号 `「」『』`、不将算子统称为“内核”）。

---

## 3. Draw.io 论文配图美学规范

所有静态 `.drawio` 遵循以下 6 条准则（参考 `src/content/posts/deepseek/08-engram/` 标杆图与 `wisp-drawio-library.xml` 元件库）：

1. **画布上下限与纵向扩容**：draw.io 画布推荐宽 `640–656px`（导出 SVG 自然宽度严格 `<= 672px`，`lint` 上限 `720px`，对齐正文 `42rem` 栏宽），严格对齐 `8px` 网格；**高度没有上限**（推荐 `320–760px`），禁止为了迁就单屏高度而压扁节点或硬塞“二合一”大图，复杂流程拆成两张独立小图。跨区连线走干净外侧走廊，不穿过第三个节点或分组标题栏；正交折线默认使用 `edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=10;`（相邻节点间距 `<= 20px` 的紧凑连接用 `jettySize=6`，避免 `jettySize=auto` 在 `< 40px` 间隙中产生回折倒钩）。
2. **字号层级、内边距与 MathJax 缩放**：核心节点、分组标题与主体标签统一用 `12px`（不再使用 `11px` 充当主标签，仅极端窄条注释允许 `11px`）；常规节点使用 `spacing=6`（分组标题 `spacingTop=8`），单行节点最低 `32px`（推荐 `36–40px`），双行卡片 `56–64px`，禁用 `16px`/`24px` 扁框放文字。站点通过 `src/styles/custom.css` 与 `wisp-diagram` 导出器对 `.wisp-diagram-body mjx-container` 设 `font-size: 0.85em`，抵消 Inter 超高 x-height（`0.545em`）相对于 MathJax SVG `ex` 基准（`0.442em`）造成的 `+23%` 视觉放大。
3. **中性底框 + 最多 3 种语义色**：外层分组容器优先中性灰淡底（`#f4f4f2` / `#e2e2dd`）或单一主色淡底，每图非 slate 色调 `<= 3` 种；重点输出靠加粗描边（`strokeWidth=2`）或虚线区分。
4. **几何编码信息，拒绝大段文字框**：善用梯形投影（`shape=trapezoid`）、算子圆（`orEllipse` ⊕ / `sumEllipse` ⊗ / `ellipse` ·）、圆柱存储（`shape=datastore`）、菱形路由（`shape=rhombus`）、叠卡（`opacity=50` 偏移 `+8,-8`）、紧凑 `16×16` 微缩矩阵块、MoE 竖向专家条带等论文级图形直接表达张量切分、维度变化与算子作用。算子圆全站统一 **`32×32`**（`strokeWidth=1.25`），`orEllipse` / `sumEllipse` 留空文本；点积/Hadamard 在单圆内仅写圆点（禁止 `\(\odot\)` 套圆），求和圆用 `\(\Sigma\)`（禁止 `\(\sum\)` 因下沉留白偏上）；相邻卡片高度取 16 的倍数以保证 `8px` 网格精确居中。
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
   检查组标题不被压住、文字不折行溢出、箭头不穿盒、暗色模式对比清晰。临时 PNG 不提交进仓库。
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

## 5. 交互动画 `<Explainer>` 两层架构与美学规范

全站交互讲解组件统一复用 `src/explainers/kit/`，**严禁手写 680px 绝对坐标 SVG 框图**，也**不再引入通用节点连线画布**：所有架构拓扑流、进程映射与多步数据路径均交由单源 `.drawio` 或 Mermaid 表达。新建或修改 `<Explainer>` 时，仅使用以下两层：

1. **Tier 1（约 85%）：HTML Flex/Grid + `motion/react` + `@number-flow/react`**
   - **适用**：矩阵与热力格、KV Cache 块表、队列调度、滑动卷积、内存合并、硬件/多流时序甘特图、集合通信、Sinkhorn 迭代、动态开关控制对比。
   - **原语**：`<StepExplainer>`（包装 `astro-wisp` 原生 `<Explainer>` 顶栏下划线阶段标签）或 `<LabExplainer>`（单行齐平控件条 + `<Slider>` / `<Segmented>`），配合 `<MatrixGrid>`、`<SlotStrip>`、`<TimelineGantt>`、`<StatStrip>` 与 `<AnimatedNumber>`。
   - **动效与弹窗边界**：用 `layout` / `layoutId` 做切步与焦点滑移；`<TimelineGantt>` 将 `left` / `width` 置于静态 `style` 并仅动画化合成器属性 `scaleX` 与 `opacity`；`<LabExplainer>` 全屏 `<dialog>` 启用 `closedby="any"`（配 `onPointerDown` + `onPointerUp` 外部点击回落）、`@starting-style` 顶层过渡与 `overscroll-behavior: contain`，图注播报通过 `.wisp-sr-only` `role="status"` 做 `300ms` 防抖 `aria-live="polite"`；禁止无限循环蚂蚁虚线、焦距框呼吸闪烁及滚入视口自动轮播；严格遵守 `<MotionConfig reducedMotion="user">`。

2. **Tier 2（约 15%）：`mafs` + `@observablehq/plot`**
   - **适用**：2D 几何旋转与向量交互（`<MafsCanvas>`）、对数 Roofline 曲线与概率分布统计图（`<PlotChart>`）；`<MafsCanvas>` 按需使用 `interactive` 切换 `role="group"`（交互）或 `role="img"`（静态几何）。
   - **令牌映射与溢出渐隐**：`.wisp-mafs-host` 与 `<PlotChart>` 均映射到 `--wisp-*` / `--wisp-hue-*` 印刷色调，跟随明暗主题自动切换；`<MatrixGrid>` 与 `<PlotChart>` 统一挂接 `data-wisp-scroll` 与 `overscroll-behavior-x: contain`，复用主题横向溢出边缘渐隐与滚链隔离。

3. **共同约束**
   - 单组件目标体量控制在 `120–280` 行（仅纯算法步骤拆 `steps.ts` + `steps.test.ts`）；
   - 布局与触控：`.wisp-step-body`、`.wisp-lab-bar` 与 `.wisp-lab .wisp-explainer__inner` 声明 `container: wisp-kit / inline-size`，窄栏响应式切换统一走 `@container wisp-kit (max-width: 34rem)`；`@media (pointer: coarse)` 下 `<Segmented>` 按钮满足 `>= 44×44`（`2.75rem`）且 `<Slider>` 热区 `block-size: 2.75rem`，自定义滑块轨道/滑块采用 `--slider-*` 局部变量（零渐变）并适配 `@media (forced-colors: active)`；
   - 保持 `12–14px` 可读字号与充足留白，拒绝“盒中套盒”的虚线边框和 4 格堆砌；
   - 仅使用 `--wisp-*` 语义令牌（每图非中性色 `<= 3` 种），零 `#hex`、零渐变、零阴影、圆角仅 `3px / 4px`；
   - **宁缺毋滥，静态步骤与架构流一律用 Draw.io / Mermaid**：纯静态多步拆解、硬件/拓扑映射对比严禁包装成无真实状态演化的交互组件；仅在真正存在状态演化、连续参数探索或有状态并发时序演示时才引入交互组件。
