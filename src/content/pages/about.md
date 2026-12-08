---
title: '关于'
description: '面向工程实践的大模型推理系统笔记：涵盖单卡与多卡基础、DeepSeek 模型演进、vLLM 引擎与 GPU 实现、昇腾插件与硬件适配、执行图与部署排障。'
---

`infra-note` 是一份关于大模型推理系统的工程笔记。读者具备 Python 基础即可起步。每一章都从可手算的小例子出发，串联公式推导、硬件约束与工程取舍，并对照 NVIDIA GPU 与华为昇腾 NPU 两套软硬件栈。

## 内容结构

全站按六个正交系列展开，涵盖单卡与多卡基础、DeepSeek 模型演进、vLLM 核心引擎与 GPU 实现、vLLM-Ascend 插件与昇腾实现、推理执行图以及部署排障手册。每个系列均以导览篇开篇，后续章节按编号逐层深入：

1. **[硬件、算子与分布式基础](../posts/foundations/)**：单卡算力与带宽瓶颈、GPU 与昇腾微架构、自注意力、KV 压缩、FlashAttention、量化与多卡通信并行。
2. **[DeepSeek 模型架构演进](../posts/deepseek/)**：从 V2 到 V4.1 的 MLA 与稀疏注意力、细粒度 MoE、mHC、Engram 与 DSpark 算法推导。
3. **[vLLM 引擎核心架构与 GPU 实现](../posts/vllm/)**：V1 进程架构、连续批调度、PagedAttention、MRV2、上下文并行、PD 协议、注意力与 MoE 后端及前沿模型 GPU 落地。
4. **[vLLM-Ascend 插件底座与昇腾实现](../posts/vllm-ascend/)**：OOT 插件、ARM 绑核、`PA_NZ`、HCCL 通信域、MegaMoE、Mooncake、量化算子与前沿模型昇腾适配。
5. **[推理执行图：CUDA Graph 与 ACL Graph](../posts/execgraph/)**：异步队列、编译分段、CUDA/ACL Graph 与 vLLM 模式编排。
6. **[部署配置与故障排查手册](../posts/ops/)**：vLLM 与昇腾启动配置模板、环境变量、Profiler 与常见异步错误码排查清单。

按前五个系列顺序阅读最连贯，部署调优与排障随时翻阅[部署配置与故障排查手册](../posts/ops/)。

## 代码与源码基准

正文中的数值验证脚本使用 Python（NumPy 与 PyTorch）编写，均可在普通 CPU 环境独立运行，方便边读边核对张量形状与中间结果。论文实测加速比与硬件跑分均注明原始出处及测试条件。

文中引用的源码路径与行号均核验自下列上游仓库的固定提交：

| 上游仓库                          | 核验提交                | 说明                           |
| --------------------------------- | ----------------------- | ------------------------------ |
| `vllm` / `vllm-ascend`            | `99b0b0b0` / `b776261e` | GPU 与昇腾推理引擎主仓         |
| `cann/runtime` / `Ascend/pytorch` | `1954820a` / `d09e29e4` | 昇腾图捕获运行时与 `torch_npu` |
| `DeepSeek-V3` / `FlashMLA`        | `9b4e9788` / `395cb3af` | 模型参考实现与 Hopper/昇腾算子 |
| `DeepEP` / `Engram`               | `f6aa38fe` / `fb7f84a2` | MoE 跨卡通信与条件记忆参考实现 |
