import { useMemo, useState } from 'react';
import {
  LabExplainer,
  Segmented,
  SlotStrip,
  StatStrip,
  TimelineGantt,
  type SlotItem,
} from '@/explainers/kit';
import {
  PD_AXIS_MAX_MS,
  PD_MODES,
  PD_TICKS,
  buildMooncakePdFlowSteps,
  type PdModeId,
} from './steps';

export { buildMooncakePdFlowSteps };

export default function MooncakePdFlowExplainer({
  title = '图 1：Mooncake PD 分离四模式时序交互实验',
}: {
  title?: string;
}) {
  const [mode, setMode] = useState<PdModeId>('pull');
  const modeSpec = useMemo(() => PD_MODES.find((m) => m.id === mode) ?? PD_MODES[0], [mode]);
  const options = useMemo(() => PD_MODES.map((m) => ({ id: m.id, label: m.tabLabel })), []);

  const pa = modeSpec.pathActive;
  const hopItems: SlotItem[] = [
    {
      id: 'p',
      label: 'P 节点 HBM',
      value: pa.pNode ? (mode === 'push' ? '逐层推送' : 'Prefill 后拉取') : '跳过计算',
      sublabel: 'Prefill + delay_free',
      tone: pa.pNode ? 'active' : 'mask',
      active: pa.pNode,
      dimmed: !pa.pNode,
      dashed: !pa.pNode,
    },
    {
      id: 'rdma',
      label: 'RDMA 跨机总线',
      value: pa.rdma ? (pa.host ? '暂存 Host 内存' : '直写 D 节点显存') : 'Host 本地命中',
      sublabel: '1.5 ms / 层',
      tone: pa.rdma ? modeSpec.pathTone : 'mask',
      active: pa.rdma,
      dimmed: !pa.rdma,
      dashed: !pa.rdma,
    },
    {
      id: 'host',
      label: 'D Host DRAM',
      value: pa.host ? (mode === 'd2rh' ? 'Hop1 + 本地 H2D' : '大页缓存命中') : '未经过',
      sublabel: '2 MiB 大页缓存',
      tone: pa.host ? 'highlight' : 'mask',
      active: pa.host,
      dimmed: !pa.host,
      dashed: !pa.host,
    },
    {
      id: 'd',
      label: 'D 节点 HBM',
      value: `TTFT ${modeSpec.ttftMs} ms`,
      sublabel: '目标槽位 + 首字解码',
      tone: 'done',
      active: pa.dNode,
    },
  ];

  return (
    <LabExplainer
      title={title}
      label="Mooncake PD 分离四模式时序实验"
      wide
      formula={modeSpec.formulaTex}
      caption={modeSpec.caption}
      onReset={() => setMode('pull')}
      controls={
        <Segmented
          ariaLabel="Mooncake PD 传输模式切换"
          options={options}
          value={mode}
          onChange={setMode}
        />
      }
    >
      <SlotStrip
        title="数据传输路径（高亮当前启用环节）"
        focusLayoutId="mooncake-pd-hop"
        items={hopItems}
      />

      <TimelineGantt
        title={modeSpec.pathLabel}
        lanes={modeSpec.lanes}
        totalTime={PD_AXIS_MAX_MS}
        unit="ms"
        ticks={[...PD_TICKS]}
        markerAt={modeSpec.ttftMs}
        markerLabel={`TTFT ${modeSpec.ttftMs} ms`}
      />

      <StatStrip
        items={[
          { label: '连接器实现', value: modeSpec.modeName, tone: 'active' },
          {
            label: 'P 端显存持块',
            value: modeSpec.vramLockMs,
            suffix: ' ms',
            decimals: 1,
            tone: modeSpec.vramLockMs === 0 ? 'done' : 'highlight',
          },
          {
            label: '端到端 TTFT',
            value: modeSpec.ttftMs,
            suffix: ' ms',
            decimals: 1,
            tone: 'done',
          },
          { label: '释放条件', value: modeSpec.releaseRule, tone: 'neutral' },
        ]}
      />
    </LabExplainer>
  );
}
