import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  LabExplainer,
  Segmented,
  SlotStrip,
  StageBlock,
  StatStrip,
  SPRING,
  assertMaxHues,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';

export type CoalescingMode = 'stride1' | 'misaligned' | 'stride2' | 'stride4' | 'ascend_biu';

export interface MemoryCoalescingState {
  mode: CoalescingMode;
  formulaTex: string;
  sectorsUsed: number;
  fetchedBytes: number;
  usefulBytes: number;
  efficiencyPct: number;
  metricPattern: string;
  metricTx: string;
  metricPayload: string;
  metricEfficiency: string;
}

const NUM_THREADS = 32;
const NUM_SECTORS = 16; // 16 x 32 B = 512 B (4 x 128 B Cache Lines)

function addressForThread(tid: number, mode: CoalescingMode): number {
  switch (mode) {
    case 'misaligned':
      return (tid + 1) * 4;
    case 'stride2':
      return tid * 8;
    case 'stride4':
      return tid * 16;
    case 'stride1':
    case 'ascend_biu':
    default:
      return tid * 4;
  }
}

function buildStateFor(mode: CoalescingMode): MemoryCoalescingState {
  switch (mode) {
    case 'misaligned':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}+1] \\;\\Longrightarrow\\; 5 \\times 32\\,\\text{B},\\; \\eta = 128/160 = 80\\%$',
        sectorsUsed: 5,
        fetchedBytes: 160,
        usefulBytes: 128,
        efficiencyPct: 80,
        metricPattern: '未对齐 $a[\\text{tid}+1]$',
        metricTx: '$5$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$160\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$80.0\\%$ ($+25\\%$ 冗余)',
      };
    case 'stride2':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}\\times 2] \\;\\Longrightarrow\\; 8 \\times 32\\,\\text{B},\\; \\eta = 50\\%$',
        sectorsUsed: 8,
        fetchedBytes: 256,
        usefulBytes: 128,
        efficiencyPct: 50,
        metricPattern: '跨步 $a[\\text{tid}\\times 2]$',
        metricTx: '$8$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$256\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$50.0\\%$ ($2\\times$ 带宽损耗)',
      };
    case 'stride4':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}\\times 4] \\;\\Longrightarrow\\; 16 \\times 32\\,\\text{B},\\; \\eta = 25\\%$',
        sectorsUsed: 16,
        fetchedBytes: 512,
        usefulBytes: 128,
        efficiencyPct: 25,
        metricPattern: '离散 $a[\\text{tid}\\times 4]$',
        metricTx: '$16$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$512\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$25.0\\%$ ($4\\times$ 带宽浪涌)',
      };
    case 'ascend_biu':
      return {
        mode,
        formulaTex:
          '$\\text{BIU 合并} \\iff \\text{双端连续} \\Rightarrow \\text{HBM}\\to\\text{UB}\\xrightarrow{\\text{NZ}}\\text{L1}$',
        sectorsUsed: 4,
        fetchedBytes: 128,
        usefulBytes: 128,
        efficiencyPct: 100,
        metricPattern: '昇腾 BIU 块搬',
        metricTx: '先 UB 后 L1 规避直写',
        metricPayload: '双端连续满突发',
        metricEfficiency: '解锁 $5\\;\\text{TB/s}$ L2',
      };
    case 'stride1':
    default:
      return {
        mode: 'stride1',
        formulaTex:
          '$a[\\text{tid}] \\;\\Longrightarrow\\; 4 \\times 32\\,\\text{B Sector},\\; \\eta = 100\\%$',
        sectorsUsed: 4,
        fetchedBytes: 128,
        usefulBytes: 128,
        efficiencyPct: 100,
        metricPattern: '连续 $a[\\text{tid}]$',
        metricTx: '$4$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$128\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$100\\%$ 有效带宽',
      };
  }
}

export function buildMemoryCoalescingSteps(): Step<MemoryCoalescingState>[] {
  assertMaxHues(['active', 'highlight', 'activation']);
  return [
    {
      label: '步长 1 连续',
      state: buildStateFor('stride1'),
      caption: 'Warp 内 32 个相邻线程读取连续元素，合并为 4 个 32 B Sector，有效带宽达 100%。',
    },
    {
      label: '错位 +1',
      state: buildStateFor('misaligned'),
      caption: '起始偏移 4 B 导致第 31 号线程跨入第 5 个 Sector，有效带宽降至 80%。',
    },
    {
      label: '步长 2',
      state: buildStateFor('stride2'),
      caption: '步长为 2 时每 Sector 仅命中半数槽位，需搬运 256 B，有效带宽腰斩至 50%。',
    },
    {
      label: '步长 4 离散',
      state: buildStateFor('stride4'),
      caption: '步长为 4 时跨满 4 条 128 B 缓存行（16 个 Sector），有效带宽跌至 25%。',
    },
    {
      label: '昇腾 BIU 块搬',
      state: buildStateFor('ascend_biu'),
      caption: '昇腾 BIU 要求源与目的双端连续，需经 MTE2 连续搬入 192 KB UB 完成 ND2NZ 再送 L1。',
    },
  ];
}

const GPU_PYRAMID = [
  { id: 'reg', label: 'Registers · 256 KB/SM · ~1 拍', activeOnGpu: false },
  { id: 'smem', label: 'SMEM / L1 · 256 KB · 32-Bank · ~25 拍', activeOnGpu: false },
  { id: 'l2', label: 'L2 Cache · 50 MB · ~200 拍', activeOnGpu: false },
  { id: 'hbm', label: 'HBM3 · 80 GB · 3.35 TB/s · ~400+ 拍', activeOnGpu: true },
] as const;

const ASCEND_PYRAMID = [
  { id: 'l0', label: 'L0A/L0B & L0C (256 KB) · Cube 累加', activeOnAscend: false },
  { id: 'ub', label: 'L1 & Vector UB (192 KB/AIV) · 显式调度', activeOnAscend: true },
  { id: 'l2', label: '共享 L2 Cache · ~5 TB/s · BIU 合并', activeOnAscend: true },
  { id: 'hbm', label: 'HBM · ND / FRACTAL_NZ · MTE2/3', activeOnAscend: false },
] as const;

export default function MemoryCoalescingExplainer({
  title = '图 4：GPU 32 字节 Sector 访存合并、昇腾 BIU 双端连续约束与双硬件存储金字塔',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'activation']);
  const [mode, setMode] = useState<CoalescingMode>('stride1');

  const s = useMemo(() => buildStateFor(mode), [mode]);
  const isAscend = mode === 'ascend_biu';
  const wasteBytes = Math.max(0, s.fetchedBytes - s.usefulBytes);

  const activeHits = useMemo(() => {
    const map = new Map<number, Set<number>>();
    for (let tid = 0; tid < NUM_THREADS; tid++) {
      const addr = addressForThread(tid, mode);
      const secIdx = Math.floor(addr / 32);
      const slotIdx = Math.floor((addr % 32) / 4);
      if (!map.has(secIdx)) map.set(secIdx, new Set());
      map.get(secIdx)!.add(slotIdx);
    }
    return map;
  }, [mode]);

  const sectorItems: SlotItem[] = useMemo(
    () =>
      Array.from({ length: NUM_SECTORS }, (_, si) => {
        const hits = activeHits.get(si)?.size ?? 0;
        const hit = hits > 0;
        const hasOverflow = mode === 'misaligned' && si === 4;
        const tone: AnyTone = !hit ? 'neutral' : hasOverflow ? 'highlight' : 'active';
        return {
          id: `sec-${si}`,
          label: `$S_{${si}}$`,
          value: hit ? `${hits * 4} B` : '0 B',
          sublabel: `L${Math.floor(si / 4)} · ${hits}/8 槽`,
          tone,
          active: hit,
          dimmed: !hit,
          dashed: !hit,
        };
      }),
    [activeHits, mode],
  );

  const caption = useMemo(() => {
    switch (mode) {
      case 'misaligned':
        return '仅因起始指针偏移 $4\\;\\text{B}$，$\\text{T0}\\dots \\text{T30}$ 落在首条 $128\\;\\text{B}$ 缓存行，而 $\\text{T31}$ 越界落入下一条缓存行的第 $5$ 个 Sector（$S_4$）；硬件被迫拉回 $160\\;\\text{B}$，有效带宽降至 $80.0\\%$。';
      case 'stride2':
        return '步长扩大为 $2$ 个 FP32 元素时，$32$ 条访存连线散开落入 $8$ 个 $32\\;\\text{B}$ Sector（横跨 $2$ 条 $128\\;\\text{B}$ 缓存行），每个 Sector 只有一半槽位被使用，有效 HBM 带宽利用率降至 $50.0\\%$。';
      case 'stride4':
        return '步长为 $4$ 个元素（$16\\;\\text{B}$）时，$32$ 个线程跨越整整 $4$ 条 $128\\;\\text{B}$ 缓存行（$16$ 个 Sector），每个 Sector 仅取走 $2$ 个 $4\\;\\text{B}$ 槽位；HBM 实搬 $512\\;\\text{B}$ 却仅用 $128\\;\\text{B}$，有效带宽仅剩 $25.0\\%$。';
      case 'ascend_biu':
        return '昇腾 AI Core 的 BIU（总线接口单元）仅在源端与目的端双双连续时才触发突发合并：工程上先由 MTE2 将连续向量搬入 $192\\;\\text{KB}$ UB，由 Vector SIMD 原地完成 ND2NZ 转置后再连续送往 L1，避免跨步直写掉档。';
      case 'stride1':
      default:
        return 'Warp 内 $32$ 个相邻线程读取连续 FP32 元素（字节 $0\\dots 127$），硬件将全部请求合并为第 0 条 $128\\;\\text{B}$ 缓存行内的 $4$ 个 $32\\;\\text{B}$ Sector（$S_0\\dots S_3$），有效带宽达到 $100\\%$。';
    }
  }, [mode]);

  return (
    <LabExplainer
      title={title}
      label="访存合并事务扇出与双硬件存储层级交互"
      formula={s.formulaTex}
      caption={caption}
      onReset={() => setMode('stride1')}
      controls={
        <Segmented
          ariaLabel="访存地址模式"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'stride1', label: '步长 1 连续' },
            { id: 'misaligned', label: '错位 +1' },
            { id: 'stride2', label: '步长 2' },
            { id: 'stride4', label: '步长 4 离散' },
            { id: 'ascend_biu', label: '昇腾 BIU 块搬' },
          ]}
        />
      }
    >
      {!isAscend ? (
        <StageBlock
          title="32 线程 Warp × 16 个 32 B Sector（4 条 128 B 缓存行）"
          badge={`${s.sectorsUsed} / 16 Sector 触发 · ${s.fetchedBytes} B`}
          tone={wasteBytes > 0 ? 'highlight' : 'active'}
        >
          <SlotStrip items={sectorItems} columns={8} compact />
          <div className="wisp-slot__sub">
            有效载荷共 128 B（32 线程 × 4 B）；灰格为随 32 B 事务空拉回的冗余字节（{wasteBytes}{' '}
            B）。
          </div>
        </StageBlock>
      ) : (
        <StageBlock
          title="华为昇腾 BIU 块搬约束与片上 ND2NZ 中转通路"
          badge="双端连续突发"
          tone="activation"
        >
          <div className="wisp-step-body">
            <SlotStrip
              title="反例：跨步直写 L1 触发 BIU 降档"
              columns={3}
              compact
              items={[
                {
                  id: 'bad-hbm',
                  label: 'HBM 稀疏 Token 读取',
                  sublabel: '源端每行 512 B 连续',
                  tone: 'neutral',
                },
                {
                  id: 'bad-mte2',
                  label: 'MTE2 跨步直写 L1',
                  sublabel: '目的步长 B_TOPK × 32 B 断开',
                  tone: 'highlight',
                  dashed: true,
                },
                {
                  id: 'bad-biu',
                  label: 'BIU 拒绝合并事务',
                  sublabel: 'L2 实测吞吐大幅下降',
                  tone: 'highlight',
                  active: true,
                },
              ]}
            />
            <SlotStrip
              title="正解：先 UB 转置再送 L1（两段均满足双端连续）"
              columns={3}
              compact
              items={[
                {
                  id: 'ok-ub',
                  label: 'HBM 连续突发读入',
                  sublabel: 'MTE2 写入 192 KB UB',
                  tone: 'activation',
                  active: true,
                },
                {
                  id: 'ok-biu',
                  label: '源与目的双端连续',
                  sublabel: 'BIU 触发满突发访存合并',
                  tone: 'activation',
                  active: true,
                },
                {
                  id: 'ok-nz',
                  label: 'Vector SIMD 转 FRACTAL_NZ',
                  sublabel: '再经 MTE3 连续送 L1 喂 Cube',
                  tone: 'active',
                  active: true,
                },
              ]}
            />
          </div>
        </StageBlock>
      )}

      <StageBlock
        title={
          isAscend
            ? '昇腾 BIU 合并带宽利用率（双端连续突发 100%）'
            : `有效带宽占比：${s.efficiencyPct}%（实搬 ${s.fetchedBytes} B = 128 B 有效 + ${wasteBytes} B 冗余）`
        }
        badge={`${s.fetchedBytes} B 总事务`}
        tone={isAscend ? 'activation' : wasteBytes > 0 ? 'highlight' : 'active'}
      >
        <div
          style={{
            display: 'flex',
            height: '1.75rem',
            borderRadius: '3px',
            overflow: 'hidden',
            border: '1px solid var(--wisp-border)',
          }}
        >
          <motion.div
            initial={false}
            animate={{ width: `${s.efficiencyPct}%` }}
            transition={SPRING}
            data-tone={isAscend ? 'activation' : 'active'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--wisp-t-fill)',
              borderRight: wasteBytes > 0 ? '1px solid var(--wisp-t-stroke)' : undefined,
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--wisp-fg)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {isAscend ? '双端连续突发 100%' : `有效 ${s.usefulBytes} B (${s.efficiencyPct}%)`}
          </motion.div>
          {wasteBytes > 0 && (
            <motion.div
              initial={false}
              animate={{ width: `${100 - s.efficiencyPct}%` }}
              transition={SPRING}
              data-tone="highlight"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--wisp-t-fill)',
                fontSize: '0.75rem',
                color: 'var(--wisp-muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
              }}
            >
              冗余 {wasteBytes} B
            </motion.div>
          )}
        </div>
      </StageBlock>

      <StageBlock title="双硬件存储金字塔（片内寄存器/UB → 共享 L2 → 片外 HBM）" tone="neutral">
        <div className="wisp-grid-2">
          <div className="wisp-step-body" style={{ gap: '0.25rem' }}>
            <div className="wisp-slot__label" style={{ textAlign: 'start' }}>
              NVIDIA GPU (H100 示例)
            </div>
            {GPU_PYRAMID.map((tier) => {
              const active = !isAscend && tier.activeOnGpu;
              return (
                <div
                  key={tier.id}
                  className="wisp-slot"
                  data-tone={active ? 'highlight' : 'neutral'}
                  data-active={active ? 'true' : undefined}
                  style={{
                    alignItems: 'flex-start',
                    textAlign: 'start',
                    padding: '0.2rem 0.5rem',
                  }}
                >
                  <span className="wisp-slot__label">{tier.label}</span>
                </div>
              );
            })}
          </div>
          <div className="wisp-step-body" style={{ gap: '0.25rem' }}>
            <div className="wisp-slot__label" style={{ textAlign: 'start' }}>
              华为昇腾 AI Core (1C2V 示例)
            </div>
            {ASCEND_PYRAMID.map((tier) => {
              const active = isAscend && tier.activeOnAscend;
              return (
                <div
                  key={tier.id}
                  className="wisp-slot"
                  data-tone={active ? 'activation' : 'neutral'}
                  data-active={active ? 'true' : undefined}
                  style={{
                    alignItems: 'flex-start',
                    textAlign: 'start',
                    padding: '0.2rem 0.5rem',
                  }}
                >
                  <span className="wisp-slot__label">{tier.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </StageBlock>

      <StatStrip
        items={[
          { label: '访存模式', value: s.metricPattern, tone: 'active' },
          {
            label: '物理事务',
            value: isAscend ? s.metricTx : s.sectorsUsed,
            suffix: isAscend ? undefined : ' × 32 B Sector',
            decimals: 0,
            tone: 'neutral',
          },
          {
            label: '实搬 / 有效',
            value: isAscend ? s.metricPayload : s.fetchedBytes,
            suffix: isAscend ? undefined : ' B / 128 B',
            decimals: 0,
            tone: 'highlight',
          },
          {
            label: '带宽效率',
            value: isAscend ? s.metricEfficiency : s.efficiencyPct,
            suffix: isAscend ? undefined : '% 有效带宽',
            decimals: 1,
            tone: isAscend ? 'activation' : wasteBytes > 0 ? 'highlight' : 'active',
          },
        ]}
      />
    </LabExplainer>
  );
}
