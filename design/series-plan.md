# 系列规划与交付总账

本文记录 `infra-note` 全站**七大系列**（共 `64` 篇文章：`7` 篇系列导览 + `57` 篇精讲正文章）的正交职责划分、四选一可视化路由与双硬件源码对照结构。写作细则见 `design/writing-guide.md`。

## 全站架构：七大系列与正交分层

站点按抽象层次正交拆分为**“硬件、算子与分布式基础 → DeepSeek 模型架构演进 → vLLM 引擎核心架构 → vLLM-Ascend 插件底座 → 推理执行图：CUDA Graph 与 ACL Graph → 双端核心实现：注意力、MoE 与模型落地 → 部署配置与故障排查手册”**七个系列。

首页 `summarizeSeries` 按系列内最新 `pubDate` 降序排列，时间锚定使首页按学习顺序精确呈现 **`foundations`（1）→ `deepseek`（2）→ `vllm`（3）→ `vllm-ascend`（4）→ `execgraph`（5）→ `implementations`（6）→ `ops`（7）**。

## 可复用组件与单源图表（文章就近 `interactive/` + `astro-wisp` + 单源 `.drawio`/`.excalidraw`）

- **交互式讲解架构**：`32` 枚文章专属 `<InteractiveFigure>` 组件（`6` 枚固定舞台语义 SVG + `22` 枚 HTML 步进/交互组件 + `4` 枚 Mafs/Plot 数学交互组件）随文章就近存放在各自 `src/content/posts/<series>/<slug>/interactive/` 下，复用 `src/interactive/kit/` 三层原语与 `astro-wisp/interactive` 外壳（新增覆盖 `deepseek/04`、`foundations/09`、`vllm/03`、`vllm/06`、`execgraph/06`、`implementations/07`、`implementations/11` 与 `implementations/12`）。
- **静态图表工作流（`design/diagram-workflow.md`）**：流程、分层、双端对照与状态转换优先采用 Pele（Mermaid）；LLM 论文结构图、矩阵网格与等比时间线直接以未压缩 `.drawio` / `.excalidraw` 为唯一真相源，配合 `wisp diagram lint --fix`、`pnpm diagram build` 与明暗 PNG 目视验收交付。

---

## 系列一：硬件、算子与分布式基础（`series.id = foundations`，`order: 1..10`，`pubDate: 2026-11-15`）

| `order` | 目录 / 篇目                         | 可视化工具组合                  | 核心讲解与硬件对照                                                 |
| :-----: | :---------------------------------- | :------------------------------ | :----------------------------------------------------------------- |
|   `1`   | `foundations/index.mdx`             | Mermaid                         | 单卡算力访存与多卡通信九章路线导览                                 |
|   `2`   | `01-workload-and-roofline`          | Interactive + Draw.io (×2)      | 单层前向算子分类、算子融合减 HBM 往返与 H800 vs 910B Roofline 曲线 |
|   `3`   | `02-gpu-and-ascend-architecture`    | Interactive (×3) + Draw.io (×2) | 全幅芯片嵌套地图、单核 SM/AI Core 硅片分布、延迟隐藏与矩阵几何重排 |
|   `4`   | `03-attention-and-rope`             | Interactive (×2) + Draw.io      | Causal $QK^\top$ 热力步进、RoPE 复平面旋转与 YaRN 频谱缩放         |
|   `5`   | `04-kv-cache-and-gqa`               | Interactive + Draw.io (×2)      | Decode KV Cache 增量步进、等宽比例 MHA/GQA/MQA 与 GPU vs `PA_NZ`   |
|   `6`   | `05-flash-attention`                | Interactive + Draw.io (×2)      | 单槽 Online Softmax Tiling、FlashMLA/FA4 与昇腾 Cube-Vector 乒乓   |
|   `7`   | `06-quantization`                   | Draw.io + Excalidraw + Merm     | 离群值与 Hadamard 旋转 SQNR、位宽比例图与 GPU/ModelSlim 量化路由   |
|   `8`   | `07-interconnects-and-collectives`  | Interactive + Draw.io+Merm      | 4-Rank Ring ReduceScatter+AllGather、Scale-Up/Out 层级与 NCCL/HCCL |
|   `9`   | `08-parallelism-and-disaggregation` | Interactive + Draw.io           | Attention DP + MoE EP 动态路由、TP/SP/CP 张量切分与 PD 分离跨机 KV |
|  `10`   | `09-moe-comm-and-overlap`           | Interactive + Draw.io           | 严格毫秒比例 DBO 双微批重叠泳道与 DeepEP vs 昇腾 MC2 硬件对比      |

---

## 系列二：DeepSeek 模型架构演进（`series.id = deepseek`，`order: 1..11`，`pubDate: 2026-11-03..2026-11-13`）

专注论文机制推导、微型数字手算、算法与硬件边界动机及 PyTorch 数值核验；双端引擎源码落地独立收归系列六 `implementations`。

| `order` | 目录 / 篇目                 | 核心讲解与硬件动机                                             |
| :-----: | :-------------------------- | :------------------------------------------------------------- |
|   `1`   | `deepseek/index.mdx`        | DeepSeek V2 → V4.1 五代模型核心机制演进路线                    |
|   `2`   | `01-mla`                    | MLA 矩阵吸收推导、Prefill/Decode 分流拐点与字节对比            |
|   `3`   | `02-swa-and-nsa`            | Attention Sink 热力分布、NSA 三分支融合门控与 GQA 硬件对齐分块 |
|   `4`   | `03-dsa`                    | V3.2 Lightning Indexer、Top-K 稀疏收集与混合精度字节对比       |
|   `5`   | `04-csa-and-hca`            | V4 $m=4$ 条件分组压缩 CSA 与跨层指针复用 HCA                   |
|   `6`   | `05-csa2-and-ced`           | V4.1 NVFP4 `288 B` CSA2、分层索引与上下文编码解码 CED 前缀重播 |
|   `7`   | `06-moe`                    | 无辅助损失动态偏置平衡、`moe_align_block_size` 与通信重叠动机  |
|   `8`   | `07-mhc`                    | 三代残差对照、Sinkhorn 投影、`10d` 访存下界与融合动机          |
|   `9`   | `08-engram`                 | N-gram 哈希查表、上下文门控、$1d/4d$ 比例与异步 Prefetch 窗口  |
|  `10`   | `09-mtp-and-dspark`         | 无损拒绝采样分布守恒、MTP/DFlash 到 DSpark 校准                |
|  `11`   | `10-architecture-synthesis` | V4.1 单 token 全链路整合、KV 收敛曲线与集群级重叠收益          |

---

## 系列三：vLLM 引擎核心架构（`series.id = vllm`，`order: 1..10`，`pubDate: 2026-10-25..2026-11-02`）

| `order` | 目录 / 篇目                                | 核心讲解内容                                                      |
| :-----: | :----------------------------------------- | :---------------------------------------------------------------- |
|   `1`   | `vllm/index.mdx`                           | vLLM V1 自顶向下三层架构与九章导览                                |
|   `2`   | `01-vllm-v1-architecture`                  | V0 GIL 痛点、V1 三层进程边界、请求生命线与 `VllmConfig` 切分      |
|   `3`   | `02-runtime-topology-and-parallel-mapping` | 进程数公式、`DP×PP×PCP×TP` 5D 映射、`shm_broadcast` 与 DP 波次    |
|   `4`   | `03-paged-attention-and-block-kv-cache`    | 三类显存碎片、PagedAttention 寻址、链式 APC、逆序 LRU 与混合 KV   |
|   `5`   | `04-continuous-batching-and-scheduler`     | 四代批处理演进、统一 `token_budget`、`FCFS`/Priority 与重算抢占   |
|   `6`   | `05-worker-and-model-runner-v2`            | Worker 冷启动显存探测、`prepare_inputs` 手算与 MRV2 五大重构      |
|   `7`   | `06-async-execution-and-launch-wall`       | CPU 发射队列、`.item()` 同步排空、跨步占位与 `AsyncOutput`        |
|   `8`   | `07-dp-coordination-and-kv-transfer`       | MoE DP 集体裁决防死锁与 `KVConnectorBase_V1` 双角色 PD 传输协议   |
|   `9`   | `08-speculative-decoding-engine`           | 五大 Speculator 家族、Triton `RejectionSampler`、融合图与回退对照 |
|  `10`   | `09-structured-outputs-and-parsing`        | 异步 FSM 编译、Triton `Bitmask`、有序采样管线、思考预算与工具解析 |

---

## 系列四：vLLM-Ascend 插件底座（`series.id = vllm-ascend`，`order: 1..7`，`pubDate: 2026-10-23..2026-10-24`）

| `order` | 目录 / 篇目                                      | 核心讲解内容                                                         |
| :-----: | :----------------------------------------------- | :------------------------------------------------------------------- |
|   `1`   | `vllm-ascend/index.mdx`                          | OOT 零分叉插件定位与昇腾六章底座导览                                 |
|   `2`   | `01-oot-plugin-and-patch-architecture`           | `entry_points`、`PrivateUse1`、六大 OOT 钩子与双进程 `patch/` 边界   |
|   `3`   | `02-hardware-abstraction-cpu-binding-and-memory` | 四代昇腾规格与 `HardwareProfile`、ARM CPU 亲和性、`CaMem` 与 MC2     |
|   `4`   | `03-npu-worker-runner-and-kv-layout`             | `NPUWorker`/MRV2、`AscendBlockTables`、`PA_NZ` 分形、共享底池与 KVPP |
|   `5`   | `04-hccl-parallel-groups-and-comm`               | 昇腾专属通信组、`HCCL_BUFFSIZE` 旁路规则与四路 MoE 分发路由骨架      |
|   `6`   | `05-mooncake-pd-and-kv-pool`                     | Mooncake Pull / Layerwise Push / D2RH、MemFabric 与分层 KV 卸载      |
|   `7`   | `06-quantization-and-custom-ops`                 | ModelSlim 量化路由与 Triton/AscendC 自定义算子接入路径               |

---

## 系列五：推理执行图：CUDA Graph 与 ACL Graph（`series.id = execgraph`，`order: 1..8`，`pubDate: 2026-10-15..2026-10-22`）

| `order` | 目录 / 篇目                                         | 核心讲解与硬件对照                                                                         |
| :-----: | :-------------------------------------------------- | :----------------------------------------------------------------------------------------- |
|   `1`   | `execgraph/index.mdx`                               | 异步算力流 → 编译静态化 → GPU 与 NPU 对称执行图七章路线                                    |
|   `2`   | `01-heterogeneous-streams-and-events`               | 异步队列、硬件角色术语、`Pushbuffer` vs `SQ/CQ`、单流 FIFO、`Event`/`Notify` 同步          |
|   `3`   | `02-torch-compile-fundamentals`                     | PyTorch 2 ASPLOS'24、`PEP 523`、`FX`、`Custom Op`、`SymInt`、分段切图与双端融合编译        |
|   `4`   | `03-cuda-graph-fundamentals`                        | Stream Capture、四道硬边界、`global_graph_pool` 与条件节点                                 |
|   `5`   | `04-vllm-cudagraph-modes`                           | `CUDAGraphMode` 五种模式、`AttentionCGSupport` 自动降级、三层同心包装与 `BreakableWrapper` |
|   `6`   | `05-acl-graph-architecture-and-capture`             | 影子模型流、`LogicSQ`、`comm.args` D2D 备份、`EndGraph` `Notify`、多流汇合与状态机         |
|   `7`   | `06-acl-graph-task-update-and-conditional-subgraph` | 变长 `Tiling`、`TaskGrp`/`TaskUpdate`、参数原地更新、`ExternalEvent`、`CondHandle` 与源码  |
|   `8`   | `07-acl-graph-fullstack-and-vllm-ascend`            | `NPUPlatform` 模式限制、昇腾注意力分级、稀疏分桶/MTP 对齐与队列配额模型                    |

---

## 系列六：双端核心实现：注意力、MoE 与模型落地（`series.id = implementations`，`order: 1..13`，`pubDate: 2026-09-15..2026-09-26`）

基于五层源码剖析范式（配置开关 → 插件挂载 → 单 token 张量主路径 → 通信与静态图边界 → NVIDIA SM80–120 vs 昇腾 310P/A2/A3/A5 代际分支与验证改码入口）。

| `order` | 目录 / 篇目                         | 核心双端源码内容                                                        |
| :-----: | :---------------------------------- | :---------------------------------------------------------------------- |
|   `1`   | `implementations/index.mdx`         | 注意力、MoE、KV Cache 与前沿模型双端源码实现十二章导览                  |
|   `2`   | `01-model-registration-and-weights` | DeepSeek 模型演进、OOT/Patch 替换边界与权重加载重排链路                 |
|   `3`   | `02-mla-dual-backend`               | `FlashMLABackend` 与 `AscendMLAImpl`（`PA_NZ`、`UpdatableGraph`）全追踪 |
|   `4`   | `03-sparse-attention-dsa-csa-ced`   | DSA 索引、CSA/CSA2 状态缓存、HSI 分层索引与 CED 有界重放                |
|   `5`   | `04-swa-hybrid-kv`                  | SWA 滑窗块管理、`HybridKVCacheCoordinator` 与双端后端实现               |
|   `6`   | `05-moe-routing-and-deepep`         | `GroupedTopKRouter`、`FusedMoEKernelModularImpl` 与 `DeepEP` 缓冲       |
|   `7`   | `06-ascend-megamoe`                 | `FusedMC2CommImpl`、`MegaMoe` 对称缓冲与 A2/A3/A5 代际分流              |
|   `8`   | `07-dynamic-eplb`                   | GPU vs `AscendEplbState` 热点监控、异步迁移与原子切换                   |
|   `9`   | `08-mhc-residual-fusion`            | mHC 四流残差在 SM80/90/100 与昇腾 NPU 的融合及 DBO 互斥边界             |
|  `10`   | `09-engram-offload-and-prefetch`    | Triton 两阶段哈希、`DPSharedEngramStorage` 与 A3/A5 卸载异步流          |
|  `11`   | `10-mtp-and-dspark-spec-decode`     | `deepseek_mtp.py` 与 `dspark` 草稿校验及滑窗索引契约                    |
|  `12`   | `11-deepseek-v41-pipeline-and-dbo`  | `DeepseekV41ForCausalLM` 整网装配、GPU DBO 与昇腾单批异步流水           |
|  `13`   | `12-kv-cache-lifecycle-and-cp`      | 单例贯通、5 个交互舞台、5D/VMM、非连续视图、Triton 槽位与 PCP/DCP       |

---

## 系列七：部署配置与故障排查手册（`series.id = ops`，`order: 1..5`，`pubDate: 2026-09-28..2026-10-02`）

| `order` | 目录 / 篇目                           | Diátaxis 类型与核心参考                                                   |
| :-----: | :------------------------------------ | :------------------------------------------------------------------------ |
|   `1`   | `ops/index.mdx`                       | 配置与排障四章参考导览                                                    |
|   `2`   | `01-vllm-launch-config-and-tuning`    | CLI 到 `VllmConfig` 校验耦合、预算手算与调优决策（5 张 Draw.io）          |
|   `3`   | `02-ascend-launch-config-and-env`     | `--additional-config`、`AscendConfig`、四代门禁与环境变量（5 张 Draw.io） |
|   `4`   | `03-profiling-and-gpu-debugging`      | `nsys` 采集陷阱、Trace 病理算术与 GPU 二分排障（4 张 Draw.io）            |
|   `5`   | `04-ascend-profiling-and-error-codes` | `torch_npu.profiler`、`plog` 跨层定位与错误码排查清单（4 张 Draw.io）     |

---

## 系列质量门与站点校验（`content.test.ts`、`style.test.ts` 与 `interactive.test.ts`）

- **四选一可视化与零遗留**：全站 `64` 篇文章按需组合 `Mermaid`、`Draw.io`、`Excalidraw` 与交互式 `<InteractiveFigure>` 组件，所有 `diagrams/` 目录零孤立未引用文件，`pnpm diagram lint --strict` 与 `pnpm diagram build` 零告警通过。
- **交互组件与风格门禁测试**：`src/interactive/__tests__/interactive.test.ts` 验证全部交互组件的步骤边界、公式配对与零硬编码 `#hex` SSR 渲染；`src/style.test.ts` 校验全站标题、小标题、句段长度、单段符号密度、直译黑名单与弯引号一致性。
- **写作与构建门禁**：`check_post.py --all --strict` 返回 `0 error / 0 warning`；`pnpm format:check`、`pnpm check` 与 `pnpm build` 全部通过。
