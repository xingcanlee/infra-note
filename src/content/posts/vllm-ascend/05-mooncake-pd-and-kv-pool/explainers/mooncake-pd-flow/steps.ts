import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues, type AnyTone, type ScrubberTrackBlock } from '@/explainers/kit';

export type PdModeId = 'pull' | 'push' | 'd2rh' | 'host-hit';

export interface PdModeSpec {
  id: PdModeId;
  tabLabel: string;
  sublabel: string;
  modeName: string;
  vramLockMs: number;
  ttftMs: number;
  releaseRule: string;
  headerTex: string;
  formulaTex: string;
  caption: string;
  blocks: readonly ScrubberTrackBlock[];
  pathTone: AnyTone;
}

export const PD_AXIS_MAX_MS = 24;
export const PD_TICKS = [0, 4, 8, 12, 16, 20, 24] as const;

export const PD_MODES: readonly PdModeSpec[] = [
  {
    id: 'pull',
    tabLabel: 'Pull 算完拉取',
    sublabel: '持 14.5ms · TTFT 15.5ms',
    modeName: 'MooncakeConnector (Pull)',
    vramLockMs: 14.5,
    ttftMs: 15.5,
    releaseRule: '收到 DONE_RECVING_MSG 后释放',
    headerTex: 'T_{\\text{hold}}^{\\text{pull}} = 8.0 + 0.5 + 6.0\\text{ ms}',
    formulaTex:
      '$T_{\\text{hold}}^{\\text{pull}} = 8.0 + 0.5 + 6.0 = 14.5\\text{ ms},\\; \\text{TTFT} = 15.5\\text{ ms}$',
    caption:
      'Pull 算完拉取：P 节点算完 $L_0\\text{–}L_3$（$8.0\\text{ ms}$）后置 delay_free 锁定 HBM，待 D 节点整批拉完 $4$ 层（$6.0\\text{ ms}$）并确认后才解锁，P 端持块达 $14.5\\text{ ms}$、TTFT $15.5\\text{ ms}$。',
    pathTone: 'active',
    blocks: [
      { start: 0, dur: 8.0, label: 'P算 L0..3', tone: 'done' },
      { start: 8.0, dur: 6.5, label: '锁块 + RDMA 拉', tone: 'error', hatched: true },
      { start: 14.5, dur: 1.0, label: '解码', tone: 'done' },
    ],
  },
  {
    id: 'push',
    tabLabel: 'Push 逐层重叠',
    sublabel: '持 9.5ms · TTFT 11.5ms',
    modeName: 'MooncakeConnectorV2 (Layerwise Push)',
    vramLockMs: 9.5,
    ttftMs: 11.5,
    releaseRule: 'wait_for_save 排空后即刻释放',
    headerTex: 'T_{\\text{hold}}^{\\text{push}} = 8.0 + 1.5\\text{ ms}',
    formulaTex:
      '$T_{\\text{hold}}^{\\text{push}} = 8.0 + 1.5 = 9.5\\text{ ms},\\; \\text{TTFT} = 11.5\\text{ ms}$',
    caption:
      'Push 逐层重叠：D 端先预分配快照（$1.0\\text{ ms}$）；P 端每算完一层即异步推写，单层传输 $1.5\\text{ ms} < 2.0\\text{ ms}$ 计算被前 $3$ 层掩盖，仅露尾层 $1.5\\text{ ms}$ 排空，持块降至 $9.5\\text{ ms}$。',
    pathTone: 'active',
    blocks: [
      { start: 0, dur: 1.0, label: '预分配', tone: 'active', dashed: true },
      { start: 1.0, dur: 8.0, label: '边算边推 L0..2', tone: 'done' },
      { start: 9.0, dur: 1.5, label: '尾层排空', tone: 'active' },
      { start: 10.5, dur: 1.0, label: '解码', tone: 'done' },
    ],
  },
  {
    id: 'd2rh',
    tabLabel: 'D2RH 驻留 Host',
    sublabel: '持 14.5ms · TTFT 22.5ms',
    modeName: 'MooncakeD2RHConnectorV1 (两跳)',
    vramLockMs: 14.5,
    ttftMs: 22.5,
    releaseRule: 'Hop 1 入驻 D DRAM 后释放 P',
    headerTex: 'T_{\\text{hop1}} = 14.5\\text{ ms},\\; T_{\\text{H2D}} = 4.0\\text{ ms}',
    formulaTex:
      '$T_{\\text{hold}}^{\\text{d2rh}} = 14.5\\text{ ms},\\; \\text{HUGEPAGE} = 2\\text{ MiB},\\; \\text{TTFT} = 22.5\\text{ ms}$',
    caption:
      'D2RH 驻留 Host：即使 D 端显存排队拥堵 $3.0\\text{ ms}$，Hop 1 仍先将 $L_0\\text{–}L_3$ 拉入 D 侧 $2\\text{ MiB}$ 大页 DRAM 并于 $14.5\\text{ ms}$ 释放 P 端，将 D 侧排队与本地 H2D 拷贝（$4.0\\text{ ms}$）完全隔离。',
    pathTone: 'active',
    blocks: [
      { start: 0, dur: 8.0, label: 'P算 L0..3', tone: 'done' },
      { start: 8.0, dur: 6.5, label: 'Hop1->DRAM', tone: 'active' },
      { start: 14.5, dur: 3.0, label: 'D拥堵', tone: 'error', hatched: true },
      { start: 17.5, dur: 4.0, label: 'H2D', tone: 'active' },
      { start: 21.5, dur: 1.0, label: '解码', tone: 'done' },
    ],
  },
  {
    id: 'host-hit',
    tabLabel: 'Host 前缀命中',
    sublabel: '持 0ms · TTFT 5.5ms',
    modeName: 'MooncakeD2RHConnectorV1 (Host 命中)',
    vramLockMs: 0,
    ttftMs: 5.5,
    releaseRule: 'Host 块读完后解锁',
    headerTex: 'T_{\\text{hold}}^{\\text{hit}} = 0\\text{ ms},\\; \\text{TPOT} \\downarrow',
    formulaTex:
      '$T_{\\text{hold}}^{\\text{hit}} = 0\\text{ ms},\\; \\text{TTFT}_{\\text{hit}} = 0.5 + 4.0 + 1.0 = 5.5\\text{ ms}$',
    caption:
      'Host 前缀命中：后续请求命中 D 侧 HostCacheKey 指纹时，短路 P 节点 Prefill 与跨机 RDMA，仅执行 $4.0\\text{ ms}$ 本地 H2D 回迁与 $1.0\\text{ ms}$ 解码，TTFT 降至 $5.5\\text{ ms}$。',
    pathTone: 'done',
    blocks: [
      { start: 0, dur: 0.5, label: '指纹', tone: 'done' },
      { start: 0.5, dur: 4.0, label: '本地 H2D', tone: 'active' },
      { start: 4.5, dur: 1.0, label: '解码', tone: 'done' },
    ],
  },
];

assertMaxHues(
  PD_MODES.flatMap((m) => m.blocks.map((b) => b.tone)),
  3,
);

export interface PdLayerVisualState {
  id: string;
  tex: string;
  status: string;
  tone: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
}

export interface PdTopologySnapshot {
  pLayers: PdLayerVisualState[];
  pFooter: string;
  pFooterTone: AnyTone;
  pFooterHatched?: boolean;
  rdmaLayers: PdLayerVisualState[];
  rdmaActive: boolean;
  rdmaText: string;
  dramLayers: PdLayerVisualState[];
  dramActive: boolean;
  dramText: string;
  dLayers: PdLayerVisualState[];
  dFooter: string;
  dFooterTone: AnyTone;
  dFooterHatched?: boolean;
  linkPRdma: boolean;
  linkRdmaD: boolean;
  linkRdmaDram: boolean;
  linkDramD: boolean;
  phaseNote: string;
}

export function evalPdTopologyAt(mode: PdModeId, t: number): PdTopologySnapshot {
  const layers = [0, 1, 2, 3];

  if (mode === 'pull') {
    const pLayers = layers.map((i): PdLayerVisualState => {
      const s = i * 2;
      const e = s + 2;
      if (t < s)
        return { id: `L${i}`, tex: `L_${i}`, status: '待算', tone: 'neutral', dashed: true };
      if (t < e) return { id: `L${i}`, tex: `L_${i}`, status: '计算', tone: 'done' };
      if (t < 14.5)
        return { id: `L${i}`, tex: `L_${i}`, status: '锁块', tone: 'error', hatched: true };
      return { id: `L${i}`, tex: `L_${i}`, status: '已释', tone: 'neutral' };
    });

    const rdmaLayers = layers.map((i): PdLayerVisualState => {
      const s = 8.5 + i * 1.5;
      const e = s + 1.5;
      if (t < s) return { id: `L${i}`, tex: `L_${i}`, status: '等', tone: 'neutral', dashed: true };
      if (t < e) return { id: `L${i}`, tex: `L_${i}`, status: '拉取', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '完成', tone: 'done' };
    });

    const dLayers = layers.map((i): PdLayerVisualState => {
      const e = 8.5 + (i + 1) * 1.5;
      if (t < 8.5 + i * 1.5)
        return { id: `L${i}`, tex: `L_${i}`, status: '空槽', tone: 'neutral', dashed: true };
      if (t < e) return { id: `L${i}`, tex: `L_${i}`, status: '写入', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '就绪', tone: 'done' };
    });

    const rdmaActive = t >= 8.5 && t < 14.5;
    return {
      pLayers,
      pFooter: t < 8 ? '计算写入' : t < 14.5 ? 'delay_free 锁块' : 'HBM 已释放',
      pFooterTone: t < 8 ? 'done' : t < 14.5 ? 'error' : 'neutral',
      pFooterHatched: t >= 8 && t < 14.5,
      rdmaLayers,
      rdmaActive,
      rdmaText:
        t < 8 ? '等待 P 算完' : t < 8.5 ? 'ZMQ 握手' : rdmaActive ? 'RDMA 拉取' : '传输完成',
      dramLayers: layers.map((i) => ({
        id: `L${i}`,
        tex: `L_${i}`,
        status: '旁路',
        tone: 'neutral',
        dashed: true,
      })),
      dramActive: false,
      dramText: '直连 D HBM',
      dLayers,
      dFooter:
        t < 8.5 ? '等元数据' : t < 14.5 ? '写入槽位' : t < 15.5 ? '首字解码' : 'TTFT 15.5 ms',
      dFooterTone: t < 8.5 ? 'neutral' : t < 14.5 ? 'active' : 'done',
      linkPRdma: rdmaActive,
      linkRdmaD: rdmaActive,
      linkRdmaDram: false,
      linkDramD: false,
      phaseNote:
        t < 8
          ? `Prefill 正在计算 L${Math.min(3, Math.floor(t / 2))}（总计算 8.0 ms），RDMA 尚未启动。`
          : t < 14.5
            ? 'P 节点算完后靠 delay_free 锁定 HBM，直到 D 节点把 L0–L3 整批拉完才能释放。'
            : '收到 DONE_RECVING_MSG 解锁 P 端，D 节点在 15.5 ms 完成首字解码。',
    };
  }

  if (mode === 'push') {
    const pLayers = layers.map((i): PdLayerVisualState => {
      const cs = 1.0 + i * 2.0;
      const ce = cs + 2.0;
      const te = ce + 1.5;
      if (t < cs)
        return { id: `L${i}`, tex: `L_${i}`, status: '待算', tone: 'neutral', dashed: true };
      if (t < ce) return { id: `L${i}`, tex: `L_${i}`, status: '计算', tone: 'done' };
      if (t < te) return { id: `L${i}`, tex: `L_${i}`, status: '在途', tone: 'active' };
      if (t < 10.5) return { id: `L${i}`, tex: `L_${i}`, status: '已推', tone: 'done' };
      return { id: `L${i}`, tex: `L_${i}`, status: '已释', tone: 'neutral' };
    });

    const rdmaLayers = layers.map((i): PdLayerVisualState => {
      const ts = 3.0 + i * 2.0;
      const te = ts + 1.5;
      if (t < ts)
        return { id: `L${i}`, tex: `L_${i}`, status: '等', tone: 'neutral', dashed: true };
      if (t < te) return { id: `L${i}`, tex: `L_${i}`, status: '推写', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '送达', tone: 'done' };
    });

    const dLayers = layers.map((i): PdLayerVisualState => {
      const ts = 3.0 + i * 2.0;
      const te = ts + 1.5;
      if (t < 1.0)
        return { id: `L${i}`, tex: `L_${i}`, status: '预留', tone: 'active', dashed: true };
      if (t < ts)
        return { id: `L${i}`, tex: `L_${i}`, status: '就绪', tone: 'neutral', dashed: true };
      if (t < te) return { id: `L${i}`, tex: `L_${i}`, status: '写入', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '落槽', tone: 'done' };
    });

    const rdmaActive = layers.some((i) => t >= 3.0 + i * 2.0 && t < 4.5 + i * 2.0);
    return {
      pLayers,
      pFooter:
        t < 1.0 ? '等元数据快照' : t < 9.0 ? '边算边推' : t < 10.5 ? 'wait_for_save' : 'HBM 已释放',
      pFooterTone: t < 1.0 ? 'neutral' : t < 9.0 ? 'done' : t < 10.5 ? 'active' : 'neutral',
      rdmaLayers,
      rdmaActive,
      rdmaText:
        t < 3.0 ? '等 L0 打点' : rdmaActive ? 'save_kv_layer' : t < 10.5 ? '间隙待命' : '全部送达',
      dramLayers: layers.map((i) => ({
        id: `L${i}`,
        tex: `L_${i}`,
        status: '旁路',
        tone: 'neutral',
        dashed: true,
      })),
      dramActive: false,
      dramText: '直连 D HBM',
      dLayers,
      dFooter:
        t < 1.0 ? '预留槽位' : t < 10.5 ? '异步承接' : t < 11.5 ? '首字解码' : 'TTFT 11.5 ms',
      dFooterTone: t < 10.5 ? 'active' : 'done',
      linkPRdma: rdmaActive,
      linkRdmaD: rdmaActive,
      linkRdmaDram: false,
      linkDramD: false,
      phaseNote:
        t < 1.0
          ? 'D 节点先预分配目标槽位并向 metaserver 登记基址快照（1.0 ms）。'
          : t < 9.0
            ? 'on_kv_cache_written 打点后立即在后台推写前一层，1.5 ms 网络完全藏在 2.0 ms 计算内。'
            : t < 10.5
              ? 'L3 计算完毕，wait_for_save 仅等待尾层 1.5 ms 排空即释放 P 块（总持块 9.5 ms）。'
              : 'D 节点在 11.5 ms 完成首字解码，比 Pull 模式提前 4.0 ms。',
    };
  }

  if (mode === 'd2rh') {
    const pLayers = layers.map((i): PdLayerVisualState => {
      const s = i * 2;
      const e = s + 2;
      if (t < s)
        return { id: `L${i}`, tex: `L_${i}`, status: '待算', tone: 'neutral', dashed: true };
      if (t < e) return { id: `L${i}`, tex: `L_${i}`, status: '计算', tone: 'done' };
      if (t < 14.5)
        return { id: `L${i}`, tex: `L_${i}`, status: '锁块', tone: 'error', hatched: true };
      return { id: `L${i}`, tex: `L_${i}`, status: '已释', tone: 'neutral' };
    });

    const rdmaLayers = layers.map((i): PdLayerVisualState => {
      const s = 8.5 + i * 1.5;
      const e = s + 1.5;
      if (t < s) return { id: `L${i}`, tex: `L_${i}`, status: '等', tone: 'neutral', dashed: true };
      if (t < e) return { id: `L${i}`, tex: `L_${i}`, status: 'Hop1', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '入池', tone: 'done' };
    });

    const dramLayers = layers.map((i): PdLayerVisualState => {
      const s = 8.5 + i * 1.5;
      if (t < s)
        return { id: `L${i}`, tex: `L_${i}`, status: '空页', tone: 'neutral', dashed: true };
      if (t < 17.5) return { id: `L${i}`, tex: `L_${i}`, status: '驻留', tone: 'active' };
      if (t < 21.5) return { id: `L${i}`, tex: `L_${i}`, status: 'H2D', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '缓存', tone: 'done' };
    });

    const dLayers = layers.map((i): PdLayerVisualState => {
      if (t < 14.5)
        return { id: `L${i}`, tex: `L_${i}`, status: '空闲', tone: 'neutral', dashed: true };
      if (t < 17.5)
        return { id: `L${i}`, tex: `L_${i}`, status: '排队', tone: 'error', hatched: true };
      const hs = 17.5 + i;
      if (t < hs)
        return { id: `L${i}`, tex: `L_${i}`, status: '等待', tone: 'neutral', dashed: true };
      if (t < hs + 1) return { id: `L${i}`, tex: `L_${i}`, status: 'H2D', tone: 'active' };
      return { id: `L${i}`, tex: `L_${i}`, status: '就绪', tone: 'done' };
    });

    const hop1Active = t >= 8.5 && t < 14.5;
    const hop2Active = t >= 17.5 && t < 21.5;
    return {
      pLayers,
      pFooter: t < 8 ? '计算写入' : t < 14.5 ? 'Hop 1 拉入 DRAM' : '14.5 ms 已释放',
      pFooterTone: t < 8 ? 'done' : t < 14.5 ? 'error' : 'done',
      pFooterHatched: t >= 8 && t < 14.5,
      rdmaLayers,
      rdmaActive: hop1Active,
      rdmaText: t < 8.5 ? '等 P 计算' : hop1Active ? 'Hop 1 -> DRAM' : 'Hop 1 完成',
      dramLayers,
      dramActive: t >= 8.5,
      dramText:
        t < 8.5
          ? '2 MiB 大页池'
          : t < 17.5
            ? 'DRAM 驻留护航'
            : hop2Active
              ? 'Hop 2 H2D'
              : '保留副本',
      dLayers,
      dFooter:
        t < 14.5
          ? 'DRAM 暂存吸收'
          : t < 17.5
            ? 'HBM 排队 3.0 ms'
            : t < 21.5
              ? '本地 H2D 回迁'
              : t < 22.5
                ? '首字解码'
                : 'TTFT 22.5 ms',
      dFooterTone: t < 14.5 ? 'neutral' : t < 17.5 ? 'error' : t < 21.5 ? 'active' : 'done',
      dFooterHatched: t >= 14.5 && t < 17.5,
      linkPRdma: hop1Active,
      linkRdmaD: false,
      linkRdmaDram: hop1Active,
      linkDramD: hop2Active,
      phaseNote:
        t < 14.5
          ? 'Hop 1 先将 KV 拉入 D 侧 2 MiB 大页 DRAM，并于 14.5 ms 提前解锁 P 节点 HBM。'
          : t < 17.5
            ? 'D 节点发生 3.0 ms HBM 排队拥堵，但 P 节点已提前释放，未受长尾影响。'
            : '拥堵消散后通过 Hop 2 本地 H2D（4.0 ms）回迁入 D HBM，于 22.5 ms 首字解码。',
    };
  }

  // host-hit
  const dramLayers = layers.map((i): PdLayerVisualState => {
    if (t < 0.5) return { id: `L${i}`, tex: `L_${i}`, status: '查表', tone: 'done' };
    if (t < 4.5) return { id: `L${i}`, tex: `L_${i}`, status: 'H2D', tone: 'active' };
    return { id: `L${i}`, tex: `L_${i}`, status: '命中', tone: 'done' };
  });

  const dLayers = layers.map((i): PdLayerVisualState => {
    const hs = 0.5 + i;
    if (t < hs)
      return { id: `L${i}`, tex: `L_${i}`, status: '待载', tone: 'neutral', dashed: true };
    if (t < hs + 1) return { id: `L${i}`, tex: `L_${i}`, status: 'H2D', tone: 'active' };
    return { id: `L${i}`, tex: `L_${i}`, status: '就绪', tone: 'done' };
  });

  const h2dActive = t >= 0.5 && t < 4.5;
  return {
    pLayers: layers.map((i) => ({
      id: `L${i}`,
      tex: `L_${i}`,
      status: '跳过',
      tone: 'neutral',
      dashed: true,
    })),
    pFooter: '短路跳过 (0 ms)',
    pFooterTone: 'neutral',
    rdmaLayers: layers.map((i) => ({
      id: `L${i}`,
      tex: `L_${i}`,
      status: '旁路',
      tone: 'neutral',
      dashed: true,
    })),
    rdmaActive: false,
    rdmaText: '零跨机流量',
    dramLayers,
    dramActive: true,
    dramText: t < 0.5 ? 'HostCacheKey 命中' : h2dActive ? '本地 H2D 回迁' : '复用完成',
    dLayers,
    dFooter:
      t < 0.5 ? '校验前缀哈希' : h2dActive ? 'H2D 回迁' : t < 5.5 ? '首字解码' : 'TTFT 5.5 ms',
    dFooterTone: h2dActive ? 'active' : 'done',
    linkPRdma: false,
    linkRdmaD: false,
    linkRdmaDram: false,
    linkDramD: h2dActive,
    phaseNote:
      t < 4.5
        ? 'HostCacheKey 指纹命中大页缓存，直接跳过 P 节点与 RDMA，本地 H2D 仅耗时 4.0 ms。'
        : '本地 H2D 完成并在 5.5 ms 完成首字解码，TTFT 相比冷拉取降低 64.5%。',
  };
}

export function buildMooncakePdFlowSteps(): Step<PdModeSpec>[] {
  return PD_MODES.map((m) => ({
    label: m.tabLabel,
    caption: m.caption,
    state: m,
  }));
}
