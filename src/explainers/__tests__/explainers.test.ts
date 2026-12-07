import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ComponentType } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Step } from 'astro-wisp/explainers';
import { describe, expect, it, vi } from 'vitest';
import {
  AnimatedNumber,
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  LabExplainer,
  MafsCanvas,
  MatrixGrid,
  MiniCodePanel,
  PlotChart,
  Segmented,
  Slider,
  SlotStrip,
  StepExplainer,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  TimelineControls,
  TimelineGantt,
  VisualBar,
  useTimeline,
} from '../kit';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import CausalAttentionExplainer, {
  buildCausalAttentionSteps,
} from '@/content/posts/foundations/03-attention-and-rope/explainers/CausalAttentionExplainer';
import KvCacheStepExplainer, {
  buildKvCacheStepSteps,
} from '@/content/posts/foundations/04-kv-cache-and-gqa/explainers/KvCacheStepExplainer';
import MemoryCoalescingExplainer, {
  buildMemoryCoalescingSteps,
} from '@/content/posts/foundations/02-gpu-and-ascend-architecture/explainers/MemoryCoalescingExplainer';
import MicroarchLatencyExplainer, {
  buildMicroarchLatencySteps,
} from '@/content/posts/foundations/02-gpu-and-ascend-architecture/explainers/MicroarchLatencyExplainer';
import OnlineSoftmaxExplainer, {
  buildOnlineSoftmaxSteps,
} from '@/content/posts/foundations/05-flash-attention/explainers/OnlineSoftmaxExplainer';
import RooflineExplainer, {
  buildRooflineSteps,
} from '@/content/posts/foundations/01-workload-and-roofline/explainers/RooflineExplainer';
import RopeRotationExplainer, {
  buildRopeRotationSteps,
} from '@/content/posts/foundations/03-attention-and-rope/explainers/RopeRotationExplainer';

import RingCollectivesExplainer, {
  buildRingCollectivesSteps,
} from '@/content/posts/foundations/07-interconnects-and-collectives/explainers/RingCollectivesExplainer';

import MoeRoutingAlignExplainer, {
  buildMoeRoutingAlignSteps,
} from '@/content/posts/deepseek/06-moe/explainers/MoeRoutingAlignExplainer';
import MlaDecodeAbsorbExplainer, {
  buildMlaDecodeAbsorbSteps,
} from '@/content/posts/deepseek/01-mla/explainers/mla-decode-absorb';
import SinkNsaRouteExplainer, {
  buildSinkNsaRouteSteps,
} from '@/content/posts/deepseek/02-swa-and-nsa/explainers/sink-nsa-route';
import DsaLightningIndexExplainer, {
  buildDsaLightningIndexSteps,
} from '@/content/posts/deepseek/03-dsa/explainers/dsa-lightning-index';
import CsaHcaRingExplainer, {
  buildCsaHcaRingSteps,
} from '@/content/posts/deepseek/04-csa-and-hca/explainers/csa-hca-ring';
import MhcSinkhornExplainer, {
  buildMhcSinkhornSteps,
} from '@/content/posts/deepseek/07-mhc/explainers/mhc-sinkhorn';
import SpecDecVerifyExplainer, {
  buildSpecDecVerifySteps,
} from '@/content/posts/deepseek/09-mtp-and-dspark/explainers/SpecDecVerifyExplainer';

import PagedSchedulerExplainer, {
  buildPagedSchedulerSteps,
} from '@/content/posts/vllm/04-continuous-batching-and-scheduler/explainers/PagedSchedulerExplainer';
import RequestLifecycleExplainer, {
  buildRequestLifecycleSteps,
} from '@/content/posts/vllm/01-vllm-v1-architecture/explainers/request-lifecycle';

import MooncakePdFlowExplainer, {
  buildMooncakePdFlowSteps,
} from '@/content/posts/vllm-ascend/05-mooncake-pd-and-kv-pool/explainers/mooncake-pd-flow';

import StreamEventPipelineExplainer, {
  buildStreamEventPipelineSteps,
} from '@/content/posts/execgraph/01-heterogeneous-streams-and-events/explainers/stream-event-pipeline';

import HybridSwaPoolExplainer, {
  buildHybridSwaPoolSteps,
} from '@/content/posts/implementations/04-swa-hybrid-kv/explainers/HybridSwaPoolExplainer';
import EplbMigrationExplainer, {
  buildEplbMigrationSteps,
} from '@/content/posts/implementations/07-dynamic-eplb/explainers/eplb-migration';
import DboMicrobatchExplainer, {
  buildDboMicrobatchSteps,
} from '@/content/posts/implementations/11-deepseek-v41-pipeline-and-dbo/explainers/dbo-microbatch';
import MoeOverlapGanttExplainer, {
  buildMoeOverlapGanttSteps,
} from '@/content/posts/foundations/09-moe-comm-and-overlap/explainers/moe-overlap-gantt';
import PrefixCacheLruExplainer, {
  buildPrefixCacheLruSteps,
} from '@/content/posts/vllm/03-paged-attention-and-block-kv-cache/explainers/prefix-cache-lru';
import PagedMappingExplainer, {
  buildPagedMappingSteps,
} from '@/content/posts/vllm/03-paged-attention-and-block-kv-cache/explainers/PagedMappingExplainer';
import AsyncStepOverlapExplainer, {
  buildAsyncStepOverlapSteps,
} from '@/content/posts/vllm/06-async-execution-and-launch-wall/explainers/async-step-overlap';
import AclTaskUpdateExplainer, {
  buildAclTaskUpdateSteps,
} from '@/content/posts/execgraph/06-acl-graph-task-update-and-conditional-subgraph/explainers/acl-task-update';
import PrefillFlopsExplainer, {
  buildPrefillFlopsSteps,
} from '@/content/posts/implementations/12-kv-cache-lifecycle-and-cp/explainers/PrefillFlopsExplainer';
import AdmissionRefcntExplainer, {
  buildAdmissionRefcntSteps,
} from '@/content/posts/implementations/12-kv-cache-lifecycle-and-cp/explainers/AdmissionRefcntExplainer';
import PhysicalMemoryLayoutExplainer, {
  buildPhysicalMemoryLayoutSteps,
} from '@/content/posts/implementations/12-kv-cache-lifecycle-and-cp/explainers/PhysicalMemoryLayoutExplainer';
import PcpTriangleBalanceExplainer, {
  buildPcpTriangleBalanceSteps,
} from '@/content/posts/implementations/12-kv-cache-lifecycle-and-cp/explainers/PcpTriangleBalanceExplainer';
import DcpSlotMappingExplainer, {
  buildDcpSlotMappingSteps,
} from '@/content/posts/implementations/12-kv-cache-lifecycle-and-cp/explainers/DcpSlotMappingExplainer';
import QuantizationPrecisionExplainer from '@/content/posts/foundations/06-quantization/explainers/QuantizationPrecisionExplainer';
import Parallel1F1BExplainer from '@/content/posts/foundations/08-parallelism-and-disaggregation/explainers/Parallel1F1BExplainer';
import CedDraftVerifyExplainer, {
  buildCedDraftVerifySteps,
} from '@/content/posts/deepseek/05-csa2-and-ced/explainers/CedDraftVerifyExplainer';
import EngramHashLookupExplainer, {
  buildEngramHashLookupSteps,
} from '@/content/posts/deepseek/08-engram/explainers/EngramHashLookupExplainer';
import DeepSeekEvolutionExplainer, {
  buildDeepSeekEvolutionSteps,
} from '@/content/posts/deepseek/10-architecture-synthesis/explainers/DeepSeekEvolutionExplainer';
import DynamoGraphBreakExplainer from '@/content/posts/execgraph/02-torch-compile-fundamentals/explainers/DynamoGraphBreakExplainer';
import CudaGraphReplayExplainer from '@/content/posts/execgraph/03-cuda-graph-fundamentals/explainers/CudaGraphReplayExplainer';
import CudaGraphModeExplainer from '@/content/posts/execgraph/04-vllm-cudagraph-modes/explainers/CudaGraphModeExplainer';
import AclGraphCaptureExplainer from '@/content/posts/execgraph/05-acl-graph-architecture-and-capture/explainers/AclGraphCaptureExplainer';
import ParallelTopologyExplainer, {
  buildParallelTopologySteps,
} from '@/content/posts/vllm/02-runtime-topology-and-parallel-mapping/explainers/ParallelTopologyExplainer';
import DpKvTransferExplainer, {
  buildDpKvTransferSteps,
} from '@/content/posts/vllm/07-dp-coordination-and-kv-transfer/explainers/DpKvTransferExplainer';
import SpeculativeEngineExplainer, {
  buildSpeculativeEngineSteps,
} from '@/content/posts/vllm/08-speculative-decoding-engine/explainers/SpeculativeEngineExplainer';
import NumaCpuBindExplainer from '@/content/posts/vllm-ascend/02-hardware-abstraction-cpu-binding-and-memory/explainers/NumaCpuBindExplainer';
import AscendKvLayoutExplainer from '@/content/posts/vllm-ascend/03-npu-worker-runner-and-kv-layout/explainers/AscendKvLayoutExplainer';
import MlaDualBackendExplainer from '@/content/posts/implementations/02-mla-dual-backend/explainers/MlaDualBackendExplainer';
import DeepEpDispatchExplainer from '@/content/posts/implementations/05-moe-routing-and-deepep/explainers/DeepEpDispatchExplainer';
import EngramPrefetchOverlapExplainer from '@/content/posts/implementations/09-engram-offload-and-prefetch/explainers/EngramPrefetchOverlapExplainer';
import KvMemoryBudgetExplainer from '@/content/posts/ops/01-vllm-launch-config-and-tuning/explainers/KvMemoryBudgetExplainer';

interface ExplainerEntry {
  name: string;
  kind: 'step' | 'lab';
  tier: 'svg' | 'html' | 'math';
  Component: ComponentType<{ title?: string }>;
  buildSteps?: () => Step<unknown>[];
}

const ALL_EXPLAINERS: ExplainerEntry[] = [
  {
    name: 'Roofline',
    kind: 'lab',
    tier: 'math',
    Component: RooflineExplainer,
    buildSteps: buildRooflineSteps,
  },
  {
    name: 'MicroarchLatency',
    kind: 'lab',
    tier: 'html',
    Component: MicroarchLatencyExplainer,
    buildSteps: buildMicroarchLatencySteps,
  },
  {
    name: 'MemoryCoalescing',
    kind: 'lab',
    tier: 'html',
    Component: MemoryCoalescingExplainer,
    buildSteps: buildMemoryCoalescingSteps,
  },
  {
    name: 'CausalAttention',
    kind: 'step',
    tier: 'html',
    Component: CausalAttentionExplainer,
    buildSteps: buildCausalAttentionSteps,
  },
  {
    name: 'RopeRotation',
    kind: 'lab',
    tier: 'math',
    Component: RopeRotationExplainer,
    buildSteps: buildRopeRotationSteps,
  },
  {
    name: 'KvCacheStep',
    kind: 'step',
    tier: 'html',
    Component: KvCacheStepExplainer,
    buildSteps: buildKvCacheStepSteps,
  },
  {
    name: 'OnlineSoftmax',
    kind: 'step',
    tier: 'html',
    Component: OnlineSoftmaxExplainer,
    buildSteps: buildOnlineSoftmaxSteps,
  },
  {
    name: 'RingCollectives',
    kind: 'step',
    tier: 'html',
    Component: RingCollectivesExplainer,
    buildSteps: buildRingCollectivesSteps,
  },
  {
    name: 'MlaDecodeAbsorb',
    kind: 'step',
    tier: 'html',
    Component: MlaDecodeAbsorbExplainer,
    buildSteps: buildMlaDecodeAbsorbSteps,
  },
  {
    name: 'SinkNsaRoute',
    kind: 'lab',
    tier: 'html',
    Component: SinkNsaRouteExplainer,
    buildSteps: buildSinkNsaRouteSteps,
  },
  {
    name: 'DsaLightningIndex',
    kind: 'step',
    tier: 'html',
    Component: DsaLightningIndexExplainer,
    buildSteps: buildDsaLightningIndexSteps,
  },
  {
    name: 'CsaHcaRing',
    kind: 'step',
    tier: 'html',
    Component: CsaHcaRingExplainer,
    buildSteps: buildCsaHcaRingSteps,
  },
  {
    name: 'MoeRoutingAlign',
    kind: 'step',
    tier: 'html',
    Component: MoeRoutingAlignExplainer,
    buildSteps: buildMoeRoutingAlignSteps,
  },
  {
    name: 'MhcSinkhorn',
    kind: 'lab',
    tier: 'html',
    Component: MhcSinkhornExplainer,
    buildSteps: buildMhcSinkhornSteps,
  },
  {
    name: 'SpecDecVerify',
    kind: 'lab',
    tier: 'math',
    Component: SpecDecVerifyExplainer,
    buildSteps: buildSpecDecVerifySteps,
  },
  {
    name: 'RequestLifecycle',
    kind: 'step',
    tier: 'html',
    Component: RequestLifecycleExplainer,
    buildSteps: buildRequestLifecycleSteps,
  },
  {
    name: 'PagedScheduler',
    kind: 'step',
    tier: 'html',
    Component: PagedSchedulerExplainer,
    buildSteps: buildPagedSchedulerSteps,
  },
  {
    name: 'MooncakePdFlow',
    kind: 'lab',
    tier: 'html',
    Component: MooncakePdFlowExplainer,
    buildSteps: buildMooncakePdFlowSteps,
  },
  {
    name: 'StreamEventPipeline',
    kind: 'lab',
    tier: 'html',
    Component: StreamEventPipelineExplainer,
    buildSteps: buildStreamEventPipelineSteps,
  },
  {
    name: 'HybridSwaPool',
    kind: 'step',
    tier: 'html',
    Component: HybridSwaPoolExplainer,
    buildSteps: buildHybridSwaPoolSteps,
  },
  {
    name: 'EplbMigration',
    kind: 'step',
    tier: 'html',
    Component: EplbMigrationExplainer,
    buildSteps: buildEplbMigrationSteps,
  },
  {
    name: 'DboMicrobatch',
    kind: 'step',
    tier: 'html',
    Component: DboMicrobatchExplainer,
    buildSteps: buildDboMicrobatchSteps,
  },
  {
    name: 'MoeOverlapGantt',
    kind: 'step',
    tier: 'html',
    Component: MoeOverlapGanttExplainer,
    buildSteps: buildMoeOverlapGanttSteps,
  },
  {
    name: 'PrefixCacheLru',
    kind: 'step',
    tier: 'svg',
    Component: PrefixCacheLruExplainer,
    buildSteps: buildPrefixCacheLruSteps,
  },
  {
    name: 'PagedMapping',
    kind: 'lab',
    tier: 'svg',
    Component: PagedMappingExplainer,
    buildSteps: buildPagedMappingSteps,
  },
  {
    name: 'AsyncStepOverlap',
    kind: 'step',
    tier: 'html',
    Component: AsyncStepOverlapExplainer,
    buildSteps: buildAsyncStepOverlapSteps,
  },
  {
    name: 'AclTaskUpdate',
    kind: 'step',
    tier: 'html',
    Component: AclTaskUpdateExplainer,
    buildSteps: buildAclTaskUpdateSteps,
  },
  {
    name: 'PrefillFlops',
    kind: 'lab',
    tier: 'math',
    Component: PrefillFlopsExplainer,
    buildSteps: buildPrefillFlopsSteps,
  },
  {
    name: 'AdmissionRefcnt',
    kind: 'lab',
    tier: 'svg',
    Component: AdmissionRefcntExplainer,
    buildSteps: buildAdmissionRefcntSteps,
  },
  {
    name: 'PhysicalMemoryLayout',
    kind: 'lab',
    tier: 'svg',
    Component: PhysicalMemoryLayoutExplainer,
    buildSteps: buildPhysicalMemoryLayoutSteps,
  },
  {
    name: 'PcpTriangleBalance',
    kind: 'lab',
    tier: 'svg',
    Component: PcpTriangleBalanceExplainer,
    buildSteps: buildPcpTriangleBalanceSteps,
  },
  {
    name: 'DcpSlotMapping',
    kind: 'step',
    tier: 'svg',
    Component: DcpSlotMappingExplainer,
    buildSteps: buildDcpSlotMappingSteps,
  },
  {
    name: 'QuantizationPrecision',
    kind: 'lab',
    tier: 'svg',
    Component: QuantizationPrecisionExplainer,
  },
  { name: 'Parallel1F1B', kind: 'lab', tier: 'svg', Component: Parallel1F1BExplainer },
  {
    name: 'CedDraftVerify',
    kind: 'step',
    tier: 'svg',
    Component: CedDraftVerifyExplainer,
    buildSteps: buildCedDraftVerifySteps,
  },
  {
    name: 'EngramHashLookup',
    kind: 'lab',
    tier: 'svg',
    Component: EngramHashLookupExplainer,
    buildSteps: buildEngramHashLookupSteps,
  },
  {
    name: 'DeepSeekEvolution',
    kind: 'lab',
    tier: 'svg',
    Component: DeepSeekEvolutionExplainer,
    buildSteps: buildDeepSeekEvolutionSteps,
  },
  { name: 'DynamoGraphBreak', kind: 'lab', tier: 'svg', Component: DynamoGraphBreakExplainer },
  { name: 'CudaGraphReplay', kind: 'lab', tier: 'svg', Component: CudaGraphReplayExplainer },
  { name: 'CudaGraphMode', kind: 'lab', tier: 'svg', Component: CudaGraphModeExplainer },
  { name: 'AclGraphCapture', kind: 'lab', tier: 'svg', Component: AclGraphCaptureExplainer },
  {
    name: 'ParallelTopology',
    kind: 'lab',
    tier: 'svg',
    Component: ParallelTopologyExplainer,
    buildSteps: buildParallelTopologySteps,
  },
  {
    name: 'DpKvTransfer',
    kind: 'step',
    tier: 'svg',
    Component: DpKvTransferExplainer,
    buildSteps: buildDpKvTransferSteps,
  },
  {
    name: 'SpeculativeEngine',
    kind: 'lab',
    tier: 'svg',
    Component: SpeculativeEngineExplainer,
    buildSteps: buildSpeculativeEngineSteps,
  },
  { name: 'NumaCpuBind', kind: 'lab', tier: 'svg', Component: NumaCpuBindExplainer },
  { name: 'AscendKvLayout', kind: 'lab', tier: 'svg', Component: AscendKvLayoutExplainer },
  { name: 'MlaDualBackend', kind: 'lab', tier: 'svg', Component: MlaDualBackendExplainer },
  { name: 'DeepEpDispatch', kind: 'lab', tier: 'svg', Component: DeepEpDispatchExplainer },
  {
    name: 'EngramPrefetchOverlap',
    kind: 'lab',
    tier: 'svg',
    Component: EngramPrefetchOverlapExplainer,
  },
  { name: 'KvMemoryBudget', kind: 'lab', tier: 'svg', Component: KvMemoryBudgetExplainer },
];

describe('all 50 interactive explainers', () => {
  it('registers all 50 explainers across 7 series', () => {
    expect(ALL_EXPLAINERS).toHaveLength(50);
  });

  it.each(ALL_EXPLAINERS)(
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
          const dollars = (unescaped.match(/\$/g) ?? []).length;
          expect(dollars % 2, `${name} step ${idx} unbalanced $: ${step.caption}`).toBe(0);
        }
      }

      const defaultMarkup = renderToStaticMarkup(createElement(Component));
      expect(defaultMarkup, `${name} default markup literal markdown`).not.toMatch(/`|\*\*/);

      const markup = renderToStaticMarkup(createElement(Component, { title: `图 1：${name}` }));
      expect(markup).toContain('wisp-explainer');
      const hasVisual =
        markup.includes('<svg') ||
        markup.includes('wisp-mafs-ssr') ||
        markup.includes('wisp-plot-host');
      expect(hasVisual, `${name} missing visual canvas`).toBe(true);
      expect(markup).not.toMatch(/\bNaN\b/);
      expect(markup).not.toContain('undefined');
      expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    },
  );
});

describe('two-tier explainer kit primitives', () => {
  it('renders InteractiveFigure, CanvasPrimitives, and TimelineControls cleanly in SSR', () => {
    const FakeTimeline = () => {
      const tl = useTimeline({ duration: 10, initialT: 4 });
      return createElement(InteractiveFigure, {
        title: '图 1：测试画布容器',
        caption: '实时说明 $t = 4.0$。',
        controls: createElement(TimelineControls, { timeline: tl, hint: '拖动游标' }),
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
    expect(canvasHtml).toContain('wisp-svg-tex');
    expect(canvasHtml).toContain('wisp-tex');
    expect(canvasHtml).toContain('wisp-scrubber');
    expect(canvasHtml).toContain('wisp-tl-bar');
    expect(canvasHtml).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('renders StepExplainer and LabExplainer shells cleanly in SSR', () => {
    const stepHtml = renderToStaticMarkup(
      createElement(StepExplainer<{ x: number }>, {
        title: '图 1：测试步进',
        steps: [
          { label: '步骤一', caption: '说明 $x=1$。', state: { x: 1 } },
          { label: '步骤二', caption: '说明 $x=2$。', state: { x: 2 } },
        ],
        getFormula: (s) => `$x = ${s.state.x}$`,
        children: (s) => createElement('div', null, String(s.state.x)),
      }),
    );
    expect(stepHtml).toContain('wisp-explainer');
    expect(stepHtml).toContain('wisp-explainer__tabs');
    expect(stepHtml).toContain('wisp-formula-line');

    const labHtml = renderToStaticMarkup(
      createElement(LabExplainer, {
        title: '图 2：微实验',
        formula: '$y = 2x$',
        caption: '实时说明 $x = 3$。',
        controls: createElement(
          'div',
          null,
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
        children: createElement(AnimatedNumber, { value: 42 }),
      }),
    );
    expect(labHtml).toContain('wisp-lab');
    expect(labHtml).toContain('wisp-lab-bar');
    expect(labHtml).toContain('wisp-seg');
    expect(labHtml).toContain('wisp-slider');
    expect(labHtml).toContain('42');
  });

  it('renders MatrixGrid, SlotStrip, TimelineGantt, PlotChart, and MafsCanvas cleanly in SSR', () => {
    const html = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(MatrixGrid, {
          title: '矩阵 $A$',
          values: [
            [1, 2],
            [null, 4],
          ],
          rowLabels: ['$r_0$', '$r_1$'],
          colLabels: ['$c_0$', '$c_1$'],
          selected: new Set(['0,1']),
        }),
        createElement(SlotStrip, {
          title: '槽位',
          focusLayoutId: 'test-focus',
          items: [
            { id: 's0', label: 'slot 0', value: 10, active: true, tone: 'active' },
            { id: 's1', label: 'slot 1', value: '—', dimmed: true },
          ],
        }),
        createElement(TimelineGantt, {
          totalTime: 10,
          lanes: [
            {
              id: 'l0',
              title: 'Stream 0',
              blocks: [{ start: 0, dur: 4, label: 'OpA', tone: 'done' }],
            },
          ],
        }),
        createElement(
          SvgStage,
          { height: 80, ariaLabel: '测试矢量舞台' },
          createElement(FlowPath, { d: 'M 10 20 L 200 20', flow: true }),
          createElement(VisualBar, {
            x: 10,
            y: 40,
            maxWidth: 160,
            ratio: 0.75,
            label: '负载',
            valueText: '75%',
          }),
        ),
        createElement(PlotChart, { ariaLabel: '图表', deps: [], build: () => ({ marks: [] }) }),
        createElement(MafsCanvas, { ariaLabel: '几何', children: null }),
      ),
    );
    expect(html).toContain('wisp-matrix');
    expect(html).toContain('wisp-strip');
    expect(html).toContain('wisp-gantt');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('wisp-svg-flow');
    expect(html).toContain('wisp-plot-host');
    expect(html).toContain('wisp-mafs-ssr');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('all explainer CSS/TSX files across 7 series reference defined --wisp-* tokens and valid formulaTex escaping', () => {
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
    const explainerFiles = [...walk(postsDir), ...walk(kitDir)].filter(
      (f) =>
        f.includes('explainers') && (f.endsWith('.tsx') || f.endsWith('.ts') || f.endsWith('.css')),
    );
    expect(explainerFiles.length).toBeGreaterThan(0);

    for (const file of explainerFiles) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/var\((--wisp-[a-z0-9-]+)\)/g)) {
        // Ignore kit-local variable --wisp-t-* / --wisp-heat
        if (m[1].startsWith('--wisp-t-') || m[1] === '--wisp-heat') continue;
        expect(definedTokens.has(m[1]), `Undefined token ${m[1]} in ${file}`).toBe(true);
      }
      if (file.endsWith('.tsx')) {
        const badJsxMath = src.match(/\w+="[^"]*\$[^"]*\\\\[^"]*"/g);
        expect(badJsxMath, `Double-escaped JSX math attr in ${file}`).toBeNull();
      }
    }

    for (const entry of ALL_EXPLAINERS) {
      if (!entry.buildSteps) continue;
      for (const step of entry.buildSteps()) {
        const tex = (step.state as { formulaTex?: string } | undefined)?.formulaTex ?? '';
        expect(tex, `Unescaped control char in ${entry.name} formulaTex`).not.toMatch(/[\t\r\f\b]/);
      }
    }
  });

  it('buildSteps omit redundant Step prefixes when provided', () => {
    for (const entry of ALL_EXPLAINERS) {
      if (!entry.buildSteps) continue;
      for (const step of entry.buildSteps()) {
        if (!step.label) continue;
        expect(step.label, `Redundant prefix in ${entry.name}`).not.toMatch(
          /^(?:Step\s*\d+|步骤\s*\d+)/i,
        );
      }
    }
  });
});
