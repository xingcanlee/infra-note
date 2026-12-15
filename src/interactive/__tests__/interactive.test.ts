import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ComponentType } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Step } from '../kit';
import { describe, expect, it, vi } from 'vitest';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  MiniCodePanel,
  Segmented,
  Slider,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  VisualBar,
  useTimeline,
} from '../kit';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import CausalAttentionInteractive, {
  buildCausalAttentionSteps,
} from '@/content/posts/foundations/03-attention-and-rope/interactive/CausalAttentionInteractive';
import KvCacheStepInteractive, {
  buildKvCacheStepSteps,
} from '@/content/posts/foundations/04-kv-cache-and-gqa/interactive/KvCacheStepInteractive';
import MemoryCoalescingInteractive, {
  buildMemoryCoalescingSteps,
} from '@/content/posts/foundations/02-gpu-and-ascend-architecture/interactive/MemoryCoalescingInteractive';
import MicroarchLatencyInteractive, {
  buildMicroarchLatencySteps,
} from '@/content/posts/foundations/02-gpu-and-ascend-architecture/interactive/MicroarchLatencyInteractive';
import OnlineSoftmaxInteractive, {
  buildOnlineSoftmaxSteps,
} from '@/content/posts/foundations/05-flash-attention/interactive/OnlineSoftmaxInteractive';
import RooflineInteractive, {
  buildRooflineSteps,
} from '@/content/posts/foundations/01-workload-and-roofline/interactive/RooflineInteractive';
import RopeRotationInteractive, {
  buildRopeRotationSteps,
} from '@/content/posts/foundations/03-attention-and-rope/interactive/RopeRotationInteractive';

import RingCollectivesInteractive, {
  buildRingCollectivesSteps,
} from '@/content/posts/foundations/07-interconnects-and-collectives/interactive/RingCollectivesInteractive';

import MoeRoutingAlignInteractive, {
  buildMoeRoutingAlignSteps,
} from '@/content/posts/deepseek/06-moe/interactive/MoeRoutingAlignInteractive';
import MlaDecodeAbsorbInteractive, {
  buildMlaDecodeAbsorbSteps,
} from '@/content/posts/deepseek/01-mla/interactive/mla-decode-absorb';
import SinkNsaRouteInteractive, {
  buildSinkNsaRouteSteps,
} from '@/content/posts/deepseek/02-swa-and-nsa/interactive/sink-nsa-route';
import DsaLightningIndexInteractive, {
  buildDsaLightningIndexSteps,
} from '@/content/posts/deepseek/03-dsa/interactive/dsa-lightning-index';
import CsaHcaRingInteractive, {
  buildCsaHcaRingSteps,
} from '@/content/posts/deepseek/04-csa-and-hca/interactive/csa-hca-ring';
import MhcSinkhornInteractive, {
  buildMhcSinkhornSteps,
} from '@/content/posts/deepseek/07-mhc/interactive/mhc-sinkhorn';
import SpecDecVerifyInteractive, {
  buildSpecDecVerifySteps,
} from '@/content/posts/deepseek/09-mtp-and-dspark/interactive/SpecDecVerifyInteractive';

import PagedSchedulerInteractive, {
  buildPagedSchedulerSteps,
} from '@/content/posts/vllm/06-kv-cache-manager-and-scheduler-protocol/interactive/PagedSchedulerInteractive';
import RequestLifecycleInteractive, {
  buildRequestLifecycleSteps,
} from '@/content/posts/vllm/01-vllm-v1-architecture/interactive/request-lifecycle';

import MooncakePdFlowInteractive, {
  buildMooncakePdFlowSteps,
} from '@/content/posts/vllm-ascend/05-ascend-pd-p2p-transfer/interactive/mooncake-pd-flow';

import StreamEventPipelineInteractive, {
  buildStreamEventPipelineSteps,
} from '@/content/posts/execgraph/01-heterogeneous-streams-and-events/interactive/stream-event-pipeline';

import HybridSwaPoolInteractive, {
  buildHybridSwaPoolSteps,
} from '@/content/posts/vllm/07-hybrid-kv-cache-and-hma/interactive/HybridSwaPoolInteractive';
import EplbMigrationInteractive, {
  buildEplbMigrationSteps,
} from '@/content/posts/vllm-ascend/11-ascend-dynamic-eplb/interactive/eplb-migration';
import DboMicrobatchInteractive, {
  buildDboMicrobatchSteps,
} from '@/content/posts/vllm/23-deepseek-v41-and-dbo-overlap/interactive/dbo-microbatch';
import MoeOverlapGanttInteractive, {
  buildMoeOverlapGanttSteps,
} from '@/content/posts/foundations/09-moe-comm-and-overlap/interactive/moe-overlap-gantt';
import PrefixCacheLruInteractive, {
  buildPrefixCacheLruSteps,
} from '@/content/posts/vllm/05-block-pool-and-prefix-caching/interactive/prefix-cache-lru';
import ContiguousWasteInteractive, {
  buildContiguousWasteSteps,
} from '@/content/posts/vllm/03-paged-attention-and-block-kv-cache/interactive/ContiguousWasteInteractive';
import PagedMappingInteractive, {
  buildPagedMappingSteps,
} from '@/content/posts/vllm/03-paged-attention-and-block-kv-cache/interactive/PagedMappingInteractive';
import AsyncStepOverlapInteractive, {
  buildAsyncStepOverlapSteps,
} from '@/content/posts/vllm/09-async-execution-and-launch-wall/interactive/async-step-overlap';
import AclTaskUpdateInteractive, {
  buildAclTaskUpdateSteps,
} from '@/content/posts/execgraph/06-acl-graph-task-update-and-conditional-subgraph/interactive/acl-task-update';
import PrefillFlopsInteractive, {
  buildPrefillFlopsSteps,
} from '@/content/posts/vllm/15-attention-backends-and-mla/interactive/PrefillFlopsInteractive';
import AdmissionRefcntInteractive, {
  buildAdmissionRefcntSteps,
} from '@/content/posts/vllm-ascend/03-npu-worker-runner-and-kv-layout/interactive/AdmissionRefcntInteractive';
import PhysicalMemoryLayoutInteractive, {
  buildPhysicalMemoryLayoutSteps,
} from '@/content/posts/vllm-ascend/03-npu-worker-runner-and-kv-layout/interactive/PhysicalMemoryLayoutInteractive';
import PcpTriangleBalanceInteractive, {
  buildPcpTriangleBalanceSteps,
} from '@/content/posts/vllm/11-context-parallel-pcp-and-dcp/interactive/PcpTriangleBalanceInteractive';
import DcpSlotMappingInteractive, {
  buildDcpSlotMappingSteps,
} from '@/content/posts/vllm/11-context-parallel-pcp-and-dcp/interactive/DcpSlotMappingInteractive';
import QuantizationPrecisionInteractive from '@/content/posts/foundations/06-quantization/interactive/QuantizationPrecisionInteractive';
import Parallel1F1BInteractive from '@/content/posts/foundations/08-parallelism-and-disaggregation/interactive/Parallel1F1BInteractive';
import CedDraftVerifyInteractive, {
  buildCedDraftVerifySteps,
} from '@/content/posts/deepseek/05-csa2-and-ced/interactive/CedDraftVerifyInteractive';
import EngramHashLookupInteractive, {
  buildEngramHashLookupSteps,
} from '@/content/posts/deepseek/08-engram/interactive/EngramHashLookupInteractive';
import DeepSeekEvolutionInteractive, {
  buildDeepSeekEvolutionSteps,
} from '@/content/posts/deepseek/10-architecture-synthesis/interactive/DeepSeekEvolutionInteractive';
import DynamoGraphBreakInteractive from '@/content/posts/execgraph/02-torch-compile-fundamentals/interactive/DynamoGraphBreakInteractive';
import CudaGraphReplayInteractive from '@/content/posts/execgraph/03-cuda-graph-fundamentals/interactive/CudaGraphReplayInteractive';
import CudaGraphModeInteractive from '@/content/posts/execgraph/04-vllm-cudagraph-modes/interactive/CudaGraphModeInteractive';
import AclGraphCaptureInteractive from '@/content/posts/execgraph/05-acl-graph-architecture-and-capture/interactive/AclGraphCaptureInteractive';
import ParallelTopologyInteractive, {
  buildParallelTopologySteps,
} from '@/content/posts/vllm/10-runtime-topology-and-collectives/interactive/ParallelTopologyInteractive';
import DpKvTransferInteractive, {
  buildDpKvTransferSteps,
} from '@/content/posts/vllm/13-pd-disaggregation-and-nixl/interactive/DpKvTransferInteractive';
import SpeculativeEngineInteractive, {
  buildSpeculativeEngineSteps,
} from '@/content/posts/vllm/19-speculative-decoding-and-mtp/interactive/SpeculativeEngineInteractive';
import NumaCpuBindInteractive from '@/content/posts/vllm-ascend/02-hardware-abstraction-cpu-binding-and-memory/interactive/NumaCpuBindInteractive';
import AscendKvLayoutInteractive from '@/content/posts/vllm-ascend/03-npu-worker-runner-and-kv-layout/interactive/AscendKvLayoutInteractive';
import MlaDualBackendInteractive from '@/content/posts/vllm-ascend/08-ascend-mla-and-swa-attention/interactive/MlaDualBackendInteractive';
import DeepEpDispatchInteractive from '@/content/posts/vllm/17-moe-routing-and-deepep/interactive/DeepEpDispatchInteractive';
import EngramPrefetchOverlapInteractive from '@/content/posts/vllm-ascend/14-ascend-engram-host-offload/interactive/EngramPrefetchOverlapInteractive';
import KvMemoryBudgetInteractive from '@/content/posts/ops/01-vllm-launch-config-and-tuning/interactive/KvMemoryBudgetInteractive';

import BatchBudgetInteractive from '@/content/posts/vllm/02-continuous-batching-and-scheduler/interactive/BatchBudgetInteractive';
import PrefixCacheInteractive from '@/content/posts/vllm/05-block-pool-and-prefix-caching/interactive/PrefixCacheInteractive';
import { checkRegistry, figures, parseArticle } from '@/lib/article-audit';
interface InteractiveEntry {
  name: string;
  kind: 'step' | 'lab';
  tier: 'svg' | 'html' | 'math';
  Component: ComponentType<{ title?: string }>;
  buildSteps?: () => Step<unknown>[];
}

const ALL_INTERACTIVE: InteractiveEntry[] = [
  { name: 'BatchBudget', kind: 'lab', tier: 'svg', Component: BatchBudgetInteractive },
  { name: 'PrefixCache', kind: 'lab', tier: 'html', Component: PrefixCacheInteractive },
  {
    name: 'Roofline',
    kind: 'lab',
    tier: 'math',
    Component: RooflineInteractive,
    buildSteps: buildRooflineSteps,
  },
  {
    name: 'MicroarchLatency',
    kind: 'lab',
    tier: 'html',
    Component: MicroarchLatencyInteractive,
    buildSteps: buildMicroarchLatencySteps,
  },
  {
    name: 'MemoryCoalescing',
    kind: 'lab',
    tier: 'html',
    Component: MemoryCoalescingInteractive,
    buildSteps: buildMemoryCoalescingSteps,
  },
  {
    name: 'CausalAttention',
    kind: 'step',
    tier: 'html',
    Component: CausalAttentionInteractive,
    buildSteps: buildCausalAttentionSteps,
  },
  {
    name: 'RopeRotation',
    kind: 'lab',
    tier: 'math',
    Component: RopeRotationInteractive,
    buildSteps: buildRopeRotationSteps,
  },
  {
    name: 'KvCacheStep',
    kind: 'step',
    tier: 'html',
    Component: KvCacheStepInteractive,
    buildSteps: buildKvCacheStepSteps,
  },
  {
    name: 'OnlineSoftmax',
    kind: 'step',
    tier: 'html',
    Component: OnlineSoftmaxInteractive,
    buildSteps: buildOnlineSoftmaxSteps,
  },
  {
    name: 'RingCollectives',
    kind: 'step',
    tier: 'html',
    Component: RingCollectivesInteractive,
    buildSteps: buildRingCollectivesSteps,
  },
  {
    name: 'MlaDecodeAbsorb',
    kind: 'step',
    tier: 'html',
    Component: MlaDecodeAbsorbInteractive,
    buildSteps: buildMlaDecodeAbsorbSteps,
  },
  {
    name: 'SinkNsaRoute',
    kind: 'lab',
    tier: 'html',
    Component: SinkNsaRouteInteractive,
    buildSteps: buildSinkNsaRouteSteps,
  },
  {
    name: 'DsaLightningIndex',
    kind: 'step',
    tier: 'html',
    Component: DsaLightningIndexInteractive,
    buildSteps: buildDsaLightningIndexSteps,
  },
  {
    name: 'CsaHcaRing',
    kind: 'step',
    tier: 'html',
    Component: CsaHcaRingInteractive,
    buildSteps: buildCsaHcaRingSteps,
  },
  {
    name: 'MoeRoutingAlign',
    kind: 'step',
    tier: 'html',
    Component: MoeRoutingAlignInteractive,
    buildSteps: buildMoeRoutingAlignSteps,
  },
  {
    name: 'MhcSinkhorn',
    kind: 'lab',
    tier: 'html',
    Component: MhcSinkhornInteractive,
    buildSteps: buildMhcSinkhornSteps,
  },
  {
    name: 'SpecDecVerify',
    kind: 'lab',
    tier: 'math',
    Component: SpecDecVerifyInteractive,
    buildSteps: buildSpecDecVerifySteps,
  },
  {
    name: 'RequestLifecycle',
    kind: 'step',
    tier: 'html',
    Component: RequestLifecycleInteractive,
    buildSteps: buildRequestLifecycleSteps,
  },
  {
    name: 'PagedScheduler',
    kind: 'step',
    tier: 'html',
    Component: PagedSchedulerInteractive,
    buildSteps: buildPagedSchedulerSteps,
  },
  {
    name: 'MooncakePdFlow',
    kind: 'lab',
    tier: 'html',
    Component: MooncakePdFlowInteractive,
    buildSteps: buildMooncakePdFlowSteps,
  },
  {
    name: 'StreamEventPipeline',
    kind: 'lab',
    tier: 'html',
    Component: StreamEventPipelineInteractive,
    buildSteps: buildStreamEventPipelineSteps,
  },
  {
    name: 'HybridSwaPool',
    kind: 'step',
    tier: 'html',
    Component: HybridSwaPoolInteractive,
    buildSteps: buildHybridSwaPoolSteps,
  },
  {
    name: 'EplbMigration',
    kind: 'step',
    tier: 'html',
    Component: EplbMigrationInteractive,
    buildSteps: buildEplbMigrationSteps,
  },
  {
    name: 'DboMicrobatch',
    kind: 'step',
    tier: 'html',
    Component: DboMicrobatchInteractive,
    buildSteps: buildDboMicrobatchSteps,
  },
  {
    name: 'MoeOverlapGantt',
    kind: 'step',
    tier: 'html',
    Component: MoeOverlapGanttInteractive,
    buildSteps: buildMoeOverlapGanttSteps,
  },
  {
    name: 'PrefixCacheLru',
    kind: 'step',
    tier: 'svg',
    Component: PrefixCacheLruInteractive,
    buildSteps: buildPrefixCacheLruSteps,
  },
  {
    name: 'ContiguousWaste',
    kind: 'lab',
    tier: 'svg',
    Component: ContiguousWasteInteractive,
    buildSteps: buildContiguousWasteSteps,
  },
  {
    name: 'PagedMapping',
    kind: 'lab',
    tier: 'svg',
    Component: PagedMappingInteractive,
    buildSteps: buildPagedMappingSteps,
  },
  {
    name: 'AsyncStepOverlap',
    kind: 'step',
    tier: 'html',
    Component: AsyncStepOverlapInteractive,
    buildSteps: buildAsyncStepOverlapSteps,
  },
  {
    name: 'AclTaskUpdate',
    kind: 'step',
    tier: 'html',
    Component: AclTaskUpdateInteractive,
    buildSteps: buildAclTaskUpdateSteps,
  },
  {
    name: 'PrefillFlops',
    kind: 'lab',
    tier: 'math',
    Component: PrefillFlopsInteractive,
    buildSteps: buildPrefillFlopsSteps,
  },
  {
    name: 'AdmissionRefcnt',
    kind: 'lab',
    tier: 'svg',
    Component: AdmissionRefcntInteractive,
    buildSteps: buildAdmissionRefcntSteps,
  },
  {
    name: 'PhysicalMemoryLayout',
    kind: 'lab',
    tier: 'svg',
    Component: PhysicalMemoryLayoutInteractive,
    buildSteps: buildPhysicalMemoryLayoutSteps,
  },
  {
    name: 'PcpTriangleBalance',
    kind: 'lab',
    tier: 'svg',
    Component: PcpTriangleBalanceInteractive,
    buildSteps: buildPcpTriangleBalanceSteps,
  },
  {
    name: 'DcpSlotMapping',
    kind: 'step',
    tier: 'svg',
    Component: DcpSlotMappingInteractive,
    buildSteps: buildDcpSlotMappingSteps,
  },
  {
    name: 'QuantizationPrecision',
    kind: 'lab',
    tier: 'svg',
    Component: QuantizationPrecisionInteractive,
  },
  { name: 'Parallel1F1B', kind: 'lab', tier: 'svg', Component: Parallel1F1BInteractive },
  {
    name: 'CedDraftVerify',
    kind: 'step',
    tier: 'svg',
    Component: CedDraftVerifyInteractive,
    buildSteps: buildCedDraftVerifySteps,
  },
  {
    name: 'EngramHashLookup',
    kind: 'lab',
    tier: 'svg',
    Component: EngramHashLookupInteractive,
    buildSteps: buildEngramHashLookupSteps,
  },
  {
    name: 'DeepSeekEvolution',
    kind: 'lab',
    tier: 'svg',
    Component: DeepSeekEvolutionInteractive,
    buildSteps: buildDeepSeekEvolutionSteps,
  },
  { name: 'DynamoGraphBreak', kind: 'lab', tier: 'svg', Component: DynamoGraphBreakInteractive },
  { name: 'CudaGraphReplay', kind: 'lab', tier: 'svg', Component: CudaGraphReplayInteractive },
  { name: 'CudaGraphMode', kind: 'lab', tier: 'svg', Component: CudaGraphModeInteractive },
  { name: 'AclGraphCapture', kind: 'lab', tier: 'svg', Component: AclGraphCaptureInteractive },
  {
    name: 'ParallelTopology',
    kind: 'lab',
    tier: 'svg',
    Component: ParallelTopologyInteractive,
    buildSteps: buildParallelTopologySteps,
  },
  {
    name: 'DpKvTransfer',
    kind: 'step',
    tier: 'svg',
    Component: DpKvTransferInteractive,
    buildSteps: buildDpKvTransferSteps,
  },
  {
    name: 'SpeculativeEngine',
    kind: 'lab',
    tier: 'svg',
    Component: SpeculativeEngineInteractive,
    buildSteps: buildSpeculativeEngineSteps,
  },
  { name: 'NumaCpuBind', kind: 'lab', tier: 'svg', Component: NumaCpuBindInteractive },
  { name: 'AscendKvLayout', kind: 'lab', tier: 'svg', Component: AscendKvLayoutInteractive },
  { name: 'MlaDualBackend', kind: 'lab', tier: 'svg', Component: MlaDualBackendInteractive },
  { name: 'DeepEpDispatch', kind: 'lab', tier: 'svg', Component: DeepEpDispatchInteractive },
  {
    name: 'EngramPrefetchOverlap',
    kind: 'lab',
    tier: 'svg',
    Component: EngramPrefetchOverlapInteractive,
  },
  { name: 'KvMemoryBudget', kind: 'lab', tier: 'svg', Component: KvMemoryBudgetInteractive },
];

describe('article interactive figures', () => {
  it('matches MDX imports and registrations in both directions', async () => {
    const loaders = import.meta.glob<Record<string, unknown>>([
      '/src/content/posts/**/interactive/**/*.{ts,tsx}',
      '!/src/**/*.test.ts',
    ]);
    const sources = import.meta.glob<string>('/src/content/posts/**/*.mdx', {
      query: '?raw',
      import: 'default',
    });
    const mounts = (
      await Promise.all(
        Object.entries(sources).map(async ([path, read]) => {
          const file = resolve(process.cwd(), path.slice(1));
          return figures(parseArticle(await read(), file), file).mounts;
        }),
      )
    ).flat();
    expect(await checkRegistry(mounts, loaders, ALL_INTERACTIVE)).toEqual([]);
  });
  it.each(ALL_INTERACTIVE)(
    '$name renders clean SSR markup with visual canvas, valid math, and tokens',
    ({ name, Component, buildSteps }) => {
      if (buildSteps) {
        const steps = buildSteps();
        expect(steps.length, `${name} empty buildSteps`).toBeGreaterThan(0);

        for (const [idx, step] of steps.entries()) {
          expect(step.label?.trim().length, `${name} step ${idx} empty label`).toBeGreaterThan(0);
          expect(step.caption.trim().length, `${name} step ${idx} empty caption`).toBeGreaterThan(
            0,
          );
          expect(step.caption, `${name} step ${idx} literal markdown`).not.toMatch(/`|\*\*/);
          const unescaped = step.caption.replace(/\\\$/g, '');
          expect(step.label + ' ' + step.caption, name).not.toMatch(/[「」『』]/);
          const dollars = (unescaped.match(/\$/g) ?? []).length;
          expect(dollars % 2, `${name} step ${idx} unbalanced $: ${step.caption}`).toBe(0);
        }
      }

      const defaultMarkup = renderToStaticMarkup(createElement(Component));
      expect(defaultMarkup, `${name} default markup literal markdown`).not.toMatch(/`|\*\*/);

      const markup = renderToStaticMarkup(createElement(Component, { title: `图 1：${name}` }));
      expect(markup).toContain('wisp-interactive');
      expect(markup, name).not.toMatch(/[「」『』]/);
      if (Component === PrefixCacheInteractive) {
        expect(markup).toContain('kv-compare__blocks');
        expect(markup).toContain('kv-compare__pair');
      } else expect(markup, `${name} missing visual canvas`).toContain('<svg');
      expect(markup).not.toMatch(/\bNaN\b/);
      expect(markup).not.toContain('undefined');
      expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    },
  );
});

describe('slimmed canvas interactive kit primitives', () => {
  it('renders InteractiveFigure, Controls, and SVG canvas primitives cleanly in SSR', () => {
    const FakeTimeline = () => {
      const tl = useTimeline({ duration: 10, initialT: 4 });
      return createElement(InteractiveFigure, {
        title: '图 1：测试画布容器',
        caption: '实时说明 $t = 4.0$。',
        playback: { playing: tl.playing, onToggle: tl.toggle, label: '播放时间轴' },
        controls: createElement(
          'div',
          { className: 'wisp-tl-bar' },
          createElement(Segmented, {
            options: [
              { id: 'a', label: '模式 A' },
              { id: 'b', label: '模式 B' },
            ],
            value: 'a',
            onChange: () => {},
            ariaLabel: '切换模式',
          }),
          createElement(Slider, {
            label: '参数 x',
            min: 1,
            max: 8,
            value: 3,
            valueText: '3',
            onChange: () => {},
          }),
        ),
        children: createElement(
          SvgStage,
          { height: 120, ariaLabel: '测试时间轴画布' },
          createElement(SvgLegend, {
            x: 16,
            y: 10,
            items: [{ label: '搬运', tone: 'active' }],
          }),
          createElement(MiniCodePanel, {
            x: 16,
            y: 28,
            width: 240,
            lines: [{ text: 's = a[i] + b[i];', active: true }],
          }),
          createElement(InteractiveCell, {
            label: '节点',
            onActivate: () => {},
            children: createElement('rect', { x: 270, y: 28, width: 40, height: 24 }),
          }),
          createElement(SvgTex, {
            x: 340,
            y: 40,
            width: 80,
            height: 24,
            tex: 'W_i^{UK}',
          }),
          createElement(FlowPath, { d: 'M 10 20 L 200 20', flow: true }),
          createElement(VisualBar, {
            x: 10,
            y: 40,
            maxWidth: 160,
            ratio: 0.75,
            label: '负载',
            valueText: '75%',
          }),
          createElement(SvgScrubber, {
            x: 16,
            y: 80,
            width: 668,
            duration: 10,
            t: tl.t,
            onSeek: tl.seek,
            tracks: [{ id: 'a', label: '方案 A', blocks: [{ start: 0, dur: 5 }] }],
          }),
        ),
      });
    };

    const canvasHtml = renderToStaticMarkup(createElement(FakeTimeline));
    expect(canvasHtml).toContain('wisp-canvas-fig');
    expect(canvasHtml).toContain('wisp-canvas-stage');
    expect(canvasHtml).toContain('wisp-interactive__demo');
    expect(canvasHtml).toContain('wisp-seg');
    expect(canvasHtml).toContain('wisp-slider');
    expect(canvasHtml).toContain('wisp-svg-stage');
    expect(canvasHtml).toContain('wisp-svg-flow');
    expect(canvasHtml).toContain('wisp-svg-tex');
    expect(canvasHtml).toContain('wisp-tex');
    expect(canvasHtml).toContain('wisp-scrubber');
    expect(canvasHtml).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('all interactive CSS/TSX files across the site reference defined --wisp-* tokens and valid formulaTex escaping', () => {
    function walk(dir: string): string[] {
      const files: string[] = [];
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          files.push(...walk(full));
        } else {
          files.push(full);
        }
      }
      return files;
    }

    const wispRoot = resolve(import.meta.dirname, '../../../node_modules/astro-wisp');
    const definedTokens = new Set<string>();
    for (const file of walk(wispRoot).filter((f) => f.endsWith('.css'))) {
      const css = readFileSync(file, 'utf8');
      for (const m of css.matchAll(/(--wisp-[a-z0-9-]+)\s*:/g)) {
        definedTokens.add(m[1]);
      }
    }

    const postsDir = resolve(import.meta.dirname, '../../content/posts');
    const kitDir = resolve(import.meta.dirname, '../kit');
    const interactiveFiles = [...walk(postsDir), ...walk(kitDir)].filter(
      (f) =>
        f.includes('interactive') &&
        (f.endsWith('.tsx') || f.endsWith('.ts') || f.endsWith('.css')),
    );
    expect(interactiveFiles.length).toBeGreaterThan(0);

    for (const file of interactiveFiles) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/var\((--wisp-[a-z0-9-]+)\)/g)) {
        // Ignore kit-local variable --wisp-t-* / --wisp-heat
        if (
          m[1].startsWith('--wisp-t-') ||
          m[1] === '--wisp-heat' ||
          m[1] === '--wisp-interactive-btn'
        )
          continue;
        expect(definedTokens.has(m[1]), `Undefined token ${m[1]} in ${file}`).toBe(true);
      }
      if (file.endsWith('.tsx')) {
        const badJsxMath = src.match(/(?:\w+="[^"]*\$|\btex=")[^"]*\\\\[^"]*"/g);
        expect(badJsxMath, `Double-escaped JSX math attr in ${file}`).toBeNull();
      }
    }

    for (const entry of ALL_INTERACTIVE) {
      if (!entry.buildSteps) continue;
      for (const step of entry.buildSteps()) {
        const tex = (step.state as { formulaTex?: string } | undefined)?.formulaTex ?? '';
        expect(tex, `Unescaped control char in ${entry.name} formulaTex`).not.toMatch(/[\t\r\f\b]/);
      }
    }
  });

  it('buildSteps omit redundant Step prefixes when provided', () => {
    for (const entry of ALL_INTERACTIVE) {
      if (!entry.buildSteps) continue;
      for (const step of entry.buildSteps()) {
        if (!step.label) continue;
        expect(step.label, `Redundant prefix in ${entry.name}`).not.toMatch(
          /^(?:Step\s*\d+|步骤\s*\d+)/i,
        );
      }
    }
  });

  it('enforces single play control and forbids raw setInterval across all interactive figures', () => {
    function walkTsx(dir: string): string[] {
      const files: string[] = [];
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          files.push(...walkTsx(full));
        } else if (full.endsWith('.tsx')) {
          files.push(full);
        }
      }
      return files;
    }

    const postsDir = resolve(import.meta.dirname, '../../content/posts');
    const tsxFiles = walkTsx(postsDir).filter((f) => f.includes('interactive'));

    for (const file of tsxFiles) {
      const src = readFileSync(file, 'utf8');
      expect(src, `Raw setInterval forbidden in ${file}`).not.toMatch(/\bsetInterval\s*\(/);
    }

    for (const { name, Component } of ALL_INTERACTIVE) {
      const html = renderToStaticMarkup(createElement(Component, { title: `图：${name}` }));
      const demoCount = (html.match(/wisp-interactive__demo/g) ?? []).length;
      const inlinePlayCount = (
        html.match(/class="[^"]*wisp-play-btn[^"]*"[^>]*>\s*(?:播放|暂停|重播)\s*</g) ?? []
      ).length;
      expect(
        inlinePlayCount,
        `${name} renders bottom TimelineControls or inline play/pause button`,
      ).toBe(0);
      expect(demoCount, `${name} must have at most 1 header play/pause button`).toBeLessThanOrEqual(
        1,
      );
    }
  });
});
