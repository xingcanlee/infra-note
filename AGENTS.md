# infra-note

## Project

基础设施技术笔记站点，使用 Astro 7 与 `astro-wisp` 主题（`base: '/infra-note'`），覆盖 `foundations`、`deepseek`、`vllm`、`vllm-ascend`、`execgraph`、`ops` 六大系列。

按任务查阅

- 写作与审稿先看 [写作指南](design/writing-guide.md)。中文编辑用工作区 `technical-writing-zh`，推理源码专题另看 `vllm-feature-guide`。首要目标是让读者能解释机制，在源码中定位关键条件。
- 增删章节、调整学习顺序时看 [系列清单](design/series-plan.md)。表格定义必需的目录与顺序。修改标题后检查导览、跨篇链接与页面锚点。
- 画图与交互参考 [图表工作流](design/diagram-workflow.md)。涉及视觉和样式时另读 `node_modules/astro-wisp/DESIGN.md`。

## Commands（Agent 可直接运行，无需请示）

环境要求：**Node ≥ 22.23.4**、**pnpm 12.18.0**、**uv**（运行 `wisp-writer` / `wisp-diagram` 脚本）。

- 开发与构建：`pnpm dev` / `pnpm build` / `pnpm preview`
- 图表工具链：
  - `pnpm diagram lint <path> --fix` / `pnpm diagram build` / `pnpm diagram lint --strict` / `pnpm diagram check`
  - 明暗 PNG 导出到系统临时目录 `$TEMP`（用于目视验收）：
    `uv run node_modules/astro-wisp/skills/wisp-diagram/scripts/wisp_diagram.py export <svg> --theme light|dark -o <tmp.png>`
- 快速复核用 `pnpm test` 和 `pnpm review:writing [文件路径 ...]`。后者只给编辑建议。
- 完整交付用 `pnpm verify`。首次运行先执行 `pnpm exec playwright install chromium`。该命令依次执行 `pnpm check`（类型、ESLint、Prettier、Vitest、图表清单）、`pnpm check:posts`、`pnpm diagram lint --strict`、`pnpm build`、`pnpm check:links` 和 `pnpm test:e2e`。不要在同一目录并发执行 Astro 检查与构建。
- 联调未发布的主题脚本，另跑 `uv run ../astro-wisp/packages/astro-wisp/skills/wisp-writer/scripts/check_post.py --all --strict --root .`。

## Ownership（路径所有权与隔离边界）

- `src/content/posts/<series>/<slug>/`：单篇文章独立所有权单元（`index.mdx`、`diagrams/`、`images/`、`interactive/`）；多篇并行或 `/swarm` 时按篇隔离，严禁跨篇越界改动。
- `src/content/pages/`：独立站点页面（如 `about.md`）。
- `src/content/posts/<series>/interactive/`：同一系列多个章节共用的逻辑和样式。修改后需核对所有使用它的章节。
- `src/interactive/kit/`：全站共享精简交互画布套件（`InteractiveFigure`、`SvgStage`、`SvgTex`、`FlowPath`、`VisualBar`、`SvgScrubber`、`Segmented`、`Slider`、`useTimeline`、`usePhaseSequence`）；影响多篇文章，多轨道模式下修改须经 `@coordinator` / `@verifier` 确认。
- `astro.config.ts`、`design/palette.json`、`design/*.md`、`src/content.test.ts`、`src/style.test.ts`、`src/interactive/__tests__/interactive.test.ts`、`src/lib/` 中的审稿与校验模块、`scripts/`、`tests/e2e/`、`.github/workflows/`：站点配置、设计规范与质量门禁；未经明确任务要求或 `@verifier` 确认不得改动或放宽检查。
- `diagrams.manifest.json`：由 `pnpm diagram build` 自动维护，禁止手改。
- `node_modules/astro-wisp/` 与 `../.tmp-research/`：**只读**外部依赖与上游源码/论文调研库（主题升级使用 `pnpm up astro-wisp`）。

## Hard Rules（内容、视觉与图表规范）

- **Frontmatter 与标题**：`series` 必须使用单行 flow YAML（`series: { id: ..., order: N }`）；正文章节标题以两位数字开头（如 `05 MLA 的两个技巧`），主题会自动排成章节号，导览 `index.mdx` 置 `order: 1` 且不加编号前缀。
- **视觉与样式**：颜色覆盖使用 `design/palette.json`（经 `wisp({ palette })` 生成 `--wisp-*` / `--wd-*` 令牌）；覆盖样式或写讲解组件遵守 `DESIGN.md`：颜色只用令牌，图标只用 Lucide，圆角仅 3px / 4px，CSS 包在 `@layer utilities` 内。
- **全站图表**。所有系列后续新增和修改图表前，先读[图表工作流](design/diagram-workflow.md)第 1 节及对应工具章节。一图一问，按关系选工具。跨正文、图表和章节沿用同一对象的符号、编号、单位、算例和颜色含义，切换场景要明说。手工配色每图最多三种非中性色，图例与图元的颜色、纹理、虚实一致。保留空块、失效和填充要能区分。
- **公式优先**。数学变量、上下标和运算用可渲染的 LaTeX，禁止用 Unicode 字形拼公式。源码、API 名和普通文本保留原样。draw.io 用 `math="1"` 和 `\(...\)`，Pele（Mermaid）支持公式的标签用 `$$...$$`，交互图在 SVG 用 `SvgTex`、HTML 用 `Tex` 或 `RichText`。Excalidraw 用短标签，公式放相邻正文，必须在图内排公式时改选支持公式的工具。
- **图表与交互交付**。静态图源与生成文件一起交付。新增交互同步登记 SSR 测试，按播放、步进或输入变化覆盖实际行为，详见图表工作流第 5 节。
- **双端源码与论文核验**：涉及 NVIDIA CUDA（`vLLM` / `FlashMLA` / `DeepEP`）与华为昇腾（`vllm-ascend` / `cann-runtime` / `torch_npu`）源码对照时，须先到 `../.tmp-research/repos/` 核实精确路径、符号与行为差异。
- **编辑判断**：不为通过长度、词汇或计数检查牺牲技术准确性。标题脱离示例仍要可读。原理、工程实现和实测结论应标明各自前提。
- **检查维护**：获授权维护规范时，同步修改对应文档、实现和正反例。记录新增拦截与不再拦截的情况。常规文章任务不得临时跳过或削弱检查。

## Done means（验收与证据标准）

- `pnpm verify` 通过。审稿提示由作者按语境判断，不按数量验收。交互改动还要说明实际验证的页面、操作、视口和未覆盖的场景。
- **图表与读者视角交付自审**。逐图核对正文算例、图例、公式括号和下标语义（如 `\exp(\cdot)\mathbf{1}` 的位置）、箭头目标及分支。全篇符号不得冲突，英文缩写仅首提时展开。自动检查通过后仍须检查实际渲染。
  - 静态图（`.drawio` / `.excalidraw`）须通过 `pnpm diagram lint --strict`。导出明暗双主题 PNG 到系统临时目录逐张确认，检查公式、文字截断、遮挡和箭头穿盒。临时 PNG 不入库。
  - Mermaid 和交互图按工作流第 2、5 节检查桌面和窄屏、明暗主题及适用的替代视图。公式不得泄漏源码，关键状态不能丢失。交互图还要核对首帧、操作指引、动态结果和重置行为。
- 报告与源码核验结论每条均附**仓库相对路径 + 1-based 行号**（本仓或 `../.tmp-research/repos/` 实际读取结果）及命令输出；未实测数据或未执行命令必须明写 `未实测`。
- `/swarm` 模式下：完成后向 `@verifier` 发送 `@verifier [done]`（≤ 15 行摘要：改动文件、执行命令及尾部输出、PNG 目视确认状态、标注 `未实测` 项）；连续受阻超过 2 次向 `@coordinator` 升级。

## Never（硬禁区）

- 禁止修改 `node_modules/astro-wisp/`、`../.tmp-research/` 或手改 `diagrams.manifest.json`。
- 禁止硬编码 `#hex`、渐变、阴影、毛玻璃、超过 `4px` 圆角、emoji / Unicode 图标；禁止在正文及视觉文本中使用直角引号 `「」『』`或连用感叹号。
- 禁止臆测 NVIDIA / 昇腾源码实现，禁止无真机编造实测吞吐或加速比，禁止将模拟算术输出称为“实测输出”。
- 禁止通过跳过测试、伪造数据或硬填数量让验证通过。
- 禁止越界修改工作区中不属于当前任务的其他未提交文章；未经明确指示，禁止 `git push`、部署或触碰 `.env*`。
