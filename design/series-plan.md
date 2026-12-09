# 系列规划与交付总账

本文记录 `infra-note` 全站**六大系列**（共 `74` 篇文章：`6` 篇系列导览 + `68` 篇精讲正文章）的正交职责划分、四选一可视化路由与双硬件源码对照结构。写作细则见 `design/writing-guide.md`。

## 全站架构：六大系列与正交分层

站点按抽象层次正交拆分为**“硬件、算子与分布式基础 → DeepSeek 模型架构演进 → vLLM 引擎核心架构与 GPU 实现 → vLLM-Ascend 插件底座与昇腾实现 → 推理执行图：CUDA Graph 与 ACL Graph → 部署配置与故障排查手册”**六个系列。

首页 `summarizeSeries` 按系列内最新 `pubDate` 降序排列，时间锚定使首页按学习顺序精确呈现 **`foundations`（1）→ `deepseek`（2）→ `vllm`（3）→ `vllm-ascend`（4）→ `execgraph`（5）→ `ops`（6）**。

---

## 系列一：硬件、算子与分布式基础（`series.id = foundations`，`order: 1..10`，`pubDate: 2026-11-15`）

| `order` | 目录 / 篇目                         | 核心讲解与硬件对照                                                 |
| :-----: | :---------------------------------- | :----------------------------------------------------------------- |
|   `1`   | `foundations/index.mdx`             | 单卡算力访存与多卡通信九章路线导览                                 |
|   `2`   | `01-workload-and-roofline`          | 单层前向算子分类、算子融合减 HBM 往返与 H800 vs 910B Roofline 曲线 |
|   `3`   | `02-gpu-and-ascend-architecture`    | 全幅芯片嵌套地图、单核 SM/AI Core 硅片分布、延迟隐藏与矩阵几何重排 |
|   `4`   | `03-attention-and-rope`             | Causal $QK^\top$ 热力步进、RoPE 复平面旋转与 YaRN 频谱缩放         |
|   `5`   | `04-kv-cache-and-gqa`               | Decode KV Cache 增量步进、等宽比例 MHA/GQA/MQA 与 GPU vs `PA_NZ`   |
|   `6`   | `05-flash-attention`                | 单槽 Online Softmax Tiling、FlashMLA/FA4 与昇腾 Cube-Vector 乒乓   |
|   `7`   | `06-quantization`                   | 离群值与 Hadamard 旋转 SQNR、位宽比例图与 GPU/ModelSlim 量化路由   |
|   `8`   | `07-interconnects-and-collectives`  | 4-Rank Ring ReduceScatter+AllGather、Scale-Up/Out 层级与 NCCL/HCCL |
|   `9`   | `08-parallelism-and-disaggregation` | Attention DP + MoE EP 动态路由、TP/SP/CP 张量切分与 PD 分离跨机 KV |
|  `10`   | `09-moe-comm-and-overlap`           | 严格毫秒比例 DBO 双微批重叠泳道与 DeepEP vs 昇腾 MC2 硬件对比      |

---

## 系列二：DeepSeek 模型架构演进（`series.id = deepseek`，`order: 1..11`，`pubDate: 2026-11-03..2026-11-13`）

专注论文机制推导、微型数字手算与算法动机；GPU 工程源码落地收归系列三 `vllm`，昇腾适配收归系列四 `vllm-ascend`。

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

## 系列三：vLLM 引擎核心架构与 GPU 实现（`series.id = vllm`，`order: 1..24`，`pubDate: 2026-10-11..2026-10-30`）

| `order` | 目录 / 篇目                                  | 核心讲解内容                                                        |
| :-----: | :------------------------------------------- | :------------------------------------------------------------------ |
|   `1`   | `vllm/index.mdx`                             | vLLM V1 引擎架构与 NVIDIA GPU 核心实现二十三章导览                  |
|   `2`   | `01-vllm-v1-architecture`                    | V1 三层进程边界、`VllmConfig` 切分、零拷贝 IPC 与分片权重加载       |
|   `3`   | `02-continuous-batching-and-scheduler`       | 四代批处理演进、统一 `token_budget`、`FCFS`/Priority 与重算抢占     |
|   `4`   | `03-paged-attention-and-block-kv-cache`      | 连续预分配显存瓶颈、虚拟内存分页映射、分块注意力与 CoW 共享         |
|   `5`   | `04-kv-cache-memory-vmm-and-block-tables`    | `block_size` 解耦、`KVCacheSpec`、`CUDA VMM` 与设备页表             |
|   `6`   | `05-block-pool-and-prefix-caching`           | 零 GC 双向链表、`_dup_ids`、链式哈希、懒驱逐与 KV Cache Events      |
|   `7`   | `06-kv-cache-manager-and-scheduler-protocol` | `allocate_slots()` 五段布局、多轮增量推进与 `KVConnectorBase_V1`    |
|   `8`   | `07-hybrid-kv-cache-and-hma`                 | `LBHNC`/`BLHNC` 分组、多管理器前缀检索与不动点协调                  |
|   `9`   | `08-worker-and-model-runner-v2`              | Worker 冷启动显存规划、常驻请求行、`StagedWriteTensor` 与 MRV2 采样 |
|  `10`   | `09-async-execution-and-launch-wall`         | CPU 发射队列、异步调度跨步占位与 `AsyncOutput` 无锁回传             |
|  `11`   | `10-runtime-topology-and-collectives`        | 5D 并行群组、`ShmRingBuffer` 与自定义归约派发                       |
|  `12`   | `11-context-parallel-pcp-and-dcp`            | PCP `DualChunkSwap` 与 DCP 交错槽位归并                             |
|  `13`   | `12-dp-coordination-and-wave-sync`           | `DPCoordinator`、`7 × dp_size` 共识矩阵与 `Dummy Batch`             |
|  `14`   | `13-pd-disaggregation-and-nixl`              | PD 隔离、`NixlConnector` 租约与 `KVOutputAggregator` 屏障           |
|  `15`   | `14-kv-offloading-and-external-pools`        | CPU LRU/ARC、Tiering 晋升、LMCache、MooncakeStore、UMBP 与 HF3FS    |
|  `16`   | `15-attention-backends-and-mla`              | `AttentionBackend` 契约、`FlashMLABackend` Seesaw 与 SWA 防护       |
|  `17`   | `16-sparse-attention-dsa-csa-ced`            | DSA `DeepSeekIndexer`、CSA 环形状态与 CED 有界重放                  |
|  `18`   | `17-moe-routing-and-deepep`                  | `GroupedTopKRouter`、量化缩放、`DeepEP` 与共享专家双流              |
|  `19`   | `18-dynamic-eplb-load-balancing`             | 热点统计、物理槽位、边染色分批迁移与原子提交                        |
|  `20`   | `19-speculative-decoding-and-mtp`            | Speculator 家族、Triton 拒绝采样与 MTP/DSpark 非因果 SWA            |
|  `21`   | `20-structured-outputs-and-parsing`          | 异步 FSM 编译、Triton `Bitmask`、有序采样与工具流式解析             |
|  `22`   | `21-mhc-residual-fusion`                     | mHC 四流残差、10-D 延迟融合与 LL/BT AllReduce 权衡                  |
|  `23`   | `22-engram-host-offload-and-prefetch`        | Engram 2 MB 大页 TLB、回溯哈希与异步 Prefetch 流水                  |
|  `24`   | `23-deepseek-v41-and-dbo-overlap`            | DeepSeek-V4.1 七子系统整网、DBO 双微批与禁分段图契约                |

---

## 系列四：vLLM-Ascend 插件底座与昇腾实现（`series.id = vllm-ascend`，`order: 1..16`，`pubDate: 2026-10-09..2026-10-24`）

每章以同生命周期阶段对照上游 `vLLM` 默认实现与 `vllm-ascend` 覆写/适配分支，并覆盖 310P/A2/A3/A5 代际分叉。

| `order` | 目录 / 篇目                                      | 核心讲解内容                                                         |
| :-----: | :----------------------------------------------- | :------------------------------------------------------------------- |
|   `1`   | `vllm-ascend/index.mdx`                          | OOT 零分叉插件定位与昇腾十五章实现导览                               |
|   `2`   | `01-oot-plugin-and-patch-architecture`           | `entry_points`、六大 OOT 钩子、模型覆写与双进程 `patch/` 隔离        |
|   `3`   | `02-hardware-abstraction-cpu-binding-and-memory` | 四代 `HardwareProfile`、ARM 绑核、`torch_npu` 分配器、MC2 与 `CaMem` |
|   `4`   | `03-npu-worker-runner-and-kv-layout`             | `NPUWorker`、`PA_NZ`、2 MiB 非连续、准入补丁与 Triton 槽位分窗       |
|   `5`   | `04-hccl-parallel-groups-and-comm`               | A3 HCCS 拓扑、专属 HCCL 通信域、量化归约与 CP 双异步流               |
|   `6`   | `05-ascend-pd-p2p-transfer`                      | Mooncake V1/V2/D2RH、非对称 TP 重排与 `SfaRemoteD2HConnector`        |
|   `7`   | `06-ascend-kv-pool-and-offloading`               | `AscendStore`（`MemCache`/`Mooncake`/`Yuanrong`）、Native/UCM 卸载   |
|   `8`   | `07-modelslim-quantization-and-custom-ops`       | ModelSlim 量化、Stage 2 `FRACTAL_NZ` 与三级自定义算子                |
|   `9`   | `08-ascend-mla-and-swa-attention`                | `AscendMLAImpl`、`UpdatableGraph` 与 SWA FIA 掩码网格                |
|  `10`   | `09-ascend-sparse-attention-sfa`                 | `AscendSFABackend`、HSI 候选折叠与稀疏索引重构                       |
|  `11`   | `10-ascend-megamoe-and-mc2`                      | `MegaMoE` / `FusedMC2` 三合一融合、共享流与 507057 守卫              |
|  `12`   | `11-ascend-dynamic-eplb`                         | STAIR 规划、HIXL 2 MB 合并与 Gloo `FRACTAL_NZ` 异步迁移              |
|  `13`   | `12-ascend-speculative-decoding-mtp-dspark`      | 昇腾 MTP/DSpark 校验、ACLGraph 持久缓冲与回退重算                    |
|  `14`   | `13-ascend-mhc-residual-fusion`                  | 昇腾成对融合 mHC 算子、序列并行切分与退出坍缩                        |
|  `15`   | `14-ascend-engram-host-offload`                  | `HostUvaBuffer`、E8M0 符号扩展、异步 Prefetch 与 ACLGraph 同步       |
|  `16`   | `15-ascend-deepseek-v41-and-external-event`      | 昇腾 DeepSeek-V4.1 单批异步流水与 `ExternalEvent` 分桶               |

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

## 系列六：部署配置与故障排查手册（`series.id = ops`，`order: 1..5`，`pubDate: 2026-09-28..2026-10-02`）

| `order` | 目录 / 篇目                           | Diátaxis 类型与核心参考                                   |
| :-----: | :------------------------------------ | :-------------------------------------------------------- |
|   `1`   | `ops/index.mdx`                       | 配置与排障四章参考导览                                    |
|   `2`   | `01-vllm-launch-config-and-tuning`    | CLI 到 `VllmConfig` 校验耦合、预算手算与调优决策          |
|   `3`   | `02-ascend-launch-config-and-env`     | `--additional-config`、`AscendConfig`、四代门禁与环境变量 |
|   `4`   | `03-profiling-and-gpu-debugging`      | `nsys` 采集陷阱、Trace 病理算术与 GPU 二分排障            |
|   `5`   | `04-ascend-profiling-and-error-codes` | `torch_npu.profiler`、`plog` 跨层定位与错误码排查清单     |

---

## 系列质量门与站点校验（`content.test.ts`、`style.test.ts` 与 `interactive.test.ts`）

- **四选一可视化与零遗留**：全站 `74` 篇文章按需组合 `Mermaid`、`Draw.io`、`Excalidraw` 与交互式 `<InteractiveFigure>` 组件，所有 `diagrams/` 目录零孤立未引用文件，`pnpm diagram lint --strict` 与 `pnpm diagram build` 零告警通过。
- **交互组件与风格门禁测试**：`src/interactive/__tests__/interactive.test.ts` 验证全部 `50` 枚交互组件的步骤边界、公式配对与零硬编码 `#hex` SSR 渲染；`src/style.test.ts` 校验全站标题、小标题、句段长度、单段符号密度、直译黑名单与弯引号一致性。
- **写作与构建门禁**：`check_post.py --all --strict` 返回 `0 error / 0 warning`；`pnpm format:check`、`pnpm check` 与 `pnpm build` 全部通过。
