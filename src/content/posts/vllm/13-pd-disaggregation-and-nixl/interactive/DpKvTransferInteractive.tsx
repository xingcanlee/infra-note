import { useState } from 'react';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import {
  FlowPath,
  InteractiveFigure,
  Segmented,
  SvgStage,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
  type Step,
} from '@/interactive/kit';

export type KvTransferMode = 'pull' | 'push';
const phases = ['P 计算完成', '交换地址', 'RDMA 传输', '释放与调度'] as const;

export interface DpKvStepState {
  mode: KvTransferMode;
  phase: number;
  sending: number;
  receiving: number;
  released: boolean;
  ready: boolean;
}

// Each side aggregates its own reports. This example shows the sender
// reporting the last completion before the receiver does.
export function buildDpKvTransferSteps(mode: KvTransferMode = 'pull'): Step<DpKvStepState>[] {
  const pull = mode === 'pull';
  function step(
    phase: number,
    label: string,
    caption: string,
    sending = 2,
    receiving = 2,
    released = false,
    ready = false,
  ) {
    return { label, caption, state: { mode, phase, sending, receiving, released, ready } };
  }
  return [
    step(
      0,
      'P 端保留源块',
      'P 端完成 Prefill。请求已退出运行队列，但传输还要读取源块，调度器暂不归还。',
    ),
    step(1, 'D 端分配目标块', 'D 端分配 d0 和 d1。请求进入 WAITING_FOR_REMOTE_KVS，等待 KV 传输。'),
    step(
      1,
      pull ? 'D 端获取源地址' : 'D 端注册目标地址',
      pull
        ? 'D 端通过握手获取 P 端的内存信息，准备从源块读取 KV。'
        : 'D 端通过 PUSH_REG 把目标地址发给 P 端，供 P 端写入 KV。',
    ),
    step(
      2,
      pull ? 'D 端发起读取' : 'P 端发起写入',
      pull
        ? 'D 端发起 NIXL READ。两个 Rank 都在读取 P 端的 KV。'
        : 'P 端发起 NIXL WRITE。两个 Rank 都在向 D 端写入 KV。',
    ),
    step(
      2,
      'Rank 0 完成传输',
      '两端都已收到 Rank 0 的完成信号。Rank 1 仍在传输，P 端必须保留源块。',
      1,
      1,
    ),
    step(
      3,
      'P 端收到最后一个发送完成信号',
      'P 端的发送计数归零，调度器收到 finished_sending。D 端还在等待自己的接收完成信号。',
      0,
      1,
    ),
    step(
      3,
      'P 端归还源块',
      'P 端调用 _free_blocks()。在这个例子中，源块没有其他引用，可以重新分配。',
      0,
      1,
      true,
    ),
    step(
      3,
      'D 端收到最后一个接收完成信号',
      'D 端的接收计数归零。调度器收到 finished_recving，记下已经收齐 KV 的请求。',
      0,
      0,
      true,
    ),
    step(
      3,
      'D 端恢复调度',
      '下一轮调度时，这条请求从 WAITING_FOR_REMOTE_KVS 回到 WAITING，等待分配计算预算。',
      0,
      0,
      true,
      true,
    ),
  ];
}

function BlockPair({
  x,
  y,
  ids,
  tone,
  status,
}: {
  x: number;
  y: number;
  ids: string[];
  tone: AnyTone;
  status: string;
}) {
  return (
    <g>
      {ids.map((id, i) => (
        <g key={id} className="wisp-svg-fade">
          <rect
            x={x + i * 92}
            y={y}
            width={86}
            height={34}
            rx={3}
            fill={toneFillVar(tone)}
            stroke={toneStrokeVar(tone)}
            strokeDasharray={tone === 'neutral' ? '4 3' : undefined}
          />
          <text
            x={x + i * 92 + 43}
            y={y + 22}
            textAnchor="middle"
            className="wisp-svg-mono"
            fill={toneStrokeVar(tone)}
          >
            {id}
          </text>
        </g>
      ))}
      <text x={x + 89} y={y + 54} textAnchor="middle" className="wisp-svg-note">
        {status}
      </text>
    </g>
  );
}

function TransferStage({ state, exchanging }: { state: DpKvStepState; exchanging: boolean }) {
  const { mode, phase, sending, receiving, released, ready } = state;
  const pull = mode === 'pull';
  const sendingStatus = released ? '源块已归还' : sending ? '保留源块' : '可以归还源块';
  const receivingStatus = ready
    ? '等待调度'
    : !phase
      ? '尚未分配'
      : receiving
        ? '等待接收完成'
        : '已收齐 KV';
  return (
    <>
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>{pull ? 'Pull · D 端读取' : 'Push · P 端写入'}</b>
          <span>KV 从 P 端传到 D 端</span>
        </div>
        <div className="kv-compact__grid" data-cols="3">
          <b>进程</b>
          <b>P 端源块</b>
          <b>D 端目标块</b>
          {[0, 1].map((rank) => (
            <div key={rank} className="kv-transfer-row">
              <span className="kv-compact__cell">Rank {rank}</span>
              <span
                className="kv-compact__cell"
                data-kind={released ? 'empty' : rank < 2 - sending ? 'done' : 'active'}
              >
                {released ? '已归还' : rank < 2 - sending ? '发送完成' : '保留'}
              </span>
              <span
                className="kv-compact__cell"
                data-kind={rank < 2 - receiving ? 'done' : phase ? 'active' : 'empty'}
              >
                {rank < 2 - receiving
                  ? '接收完成'
                  : !phase
                    ? '待分配'
                    : phase === 1
                      ? '已分配'
                      : phase === 2
                        ? '传输中'
                        : '待确认'}
              </span>
            </div>
          ))}
        </div>
        <div className="kv-compact__heading">
          <b>发送待确认 {sending} / 2</b>
          <span>{sendingStatus}</span>
        </div>
        <div className="kv-compact__heading">
          <b>接收待确认 {receiving} / 2</b>
          <span>{receivingStatus}</span>
        </div>
      </div>
      <SvgStage
        width={700}
        height={304}
        ariaLabel="从 P 端到 D 端的两路 KV 传输，发送和接收分别统计完成信号"
      >
        <text x={107} y={26} textAnchor="middle" className="wisp-svg-title">
          P 端 · 源块
        </text>
        <text x={593} y={26} textAnchor="middle" className="wisp-svg-title">
          D 端 · 目标块
        </text>
        <text
          x={350}
          y={22}
          textAnchor="middle"
          className="wisp-svg-note"
          fill={exchanging ? toneStrokeVar('highlight') : 'var(--wisp-muted)'}
        >
          {pull ? 'D 端请求源地址' : 'D 端发送 PUSH_REG'}
        </text>
        <FlowPath
          d="M 494 34 L 206 34"
          tone="highlight"
          active={exchanging}
          flow={exchanging}
          dashed={!exchanging}
          dimmed={!exchanging}
        />
        {[0, 1].map((rank) => {
          const y = 56 + rank * 82;
          const sent = rank < 2 - sending;
          const received = rank < 2 - receiving;
          const moving = phase === 2 && !sent;
          const tone = sent ? 'done' : moving ? 'active' : 'neutral';
          const action = sent
            ? '传输完成'
            : moving
              ? pull
                ? 'NIXL READ'
                : 'NIXL WRITE'
              : '等待传输';
          return (
            <g key={rank}>
              <BlockPair
                x={18}
                y={y}
                ids={['b4', 'b5']}
                tone={released ? 'neutral' : 'active'}
                status={released ? '已归还' : sent ? '发送完成，仍有引用' : '保留源块'}
              />
              <text
                x={350}
                y={y + 10}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(tone)}
              >
                Rank {rank} · {action}
              </text>
              <FlowPath
                d={'M 206 ' + (y + 26) + ' L 494 ' + (y + 26)}
                tone={tone}
                active={sent || moving}
                flow={moving}
                dashed={!sent && !moving}
                strokeWidth={moving ? 2.4 : 1.5}
              />
              <BlockPair
                x={504}
                y={y}
                ids={phase ? ['d0', 'd1'] : ['—', '—']}
                tone={received ? 'done' : phase ? 'highlight' : 'neutral'}
                status={
                  received
                    ? '接收完成'
                    : sent
                      ? '等待接收确认'
                      : moving
                        ? '正在接收'
                        : phase
                          ? '已分配'
                          : '未分配'
                }
              />
            </g>
          );
        })}
        <line x1={18} x2={682} y1={212} y2={212} stroke="var(--wisp-border)" />
        {[sending, receiving].map((pending, i) => {
          const x = 18 + i * 346;
          const tone = pending ? 'highlight' : 'done';
          return (
            <g key={i}>
              <text x={x} y={238} className="wisp-svg-title">
                {i ? '接收' : '发送'}待确认 {pending} / 2
              </text>
              <text x={x + 318} y={238} textAnchor="end" className="wisp-svg-note">
                {i ? receivingStatus : sendingStatus}
              </text>
              {[0, 1].map((rank) => (
                <rect
                  key={rank}
                  x={x + rank * 162}
                  y={250}
                  width={156}
                  height={10}
                  rx={3}
                  className="wisp-svg-fade"
                  fill={rank < 2 - pending ? toneStrokeVar('done') : toneFillVar(tone)}
                  stroke={rank < 2 - pending ? toneStrokeVar('done') : toneStrokeVar(tone)}
                />
              ))}
              <text
                x={x}
                y={284}
                className="wisp-svg-mono"
                fill={pending ? 'var(--wisp-muted)' : toneStrokeVar('done')}
              >
                {i
                  ? ready
                    ? 'WAITING'
                    : !phase
                      ? '尚未入队'
                      : receiving
                        ? 'WAITING_FOR_REMOTE_KVS'
                        : 'finished_recving'
                  : released
                    ? '_free_blocks()'
                    : sending
                      ? 'ref_cnt = 1'
                      : 'finished_sending'}
              </text>
            </g>
          );
        })}
      </SvgStage>
    </>
  );
}

export function DpKvTransferInteractive({ title = '图 5：KV 传输与源块释放' }: { title?: string }) {
  assertMaxHues(['active', 'done', 'highlight']);
  const [mode, setMode] = useState<KvTransferMode>('pull');
  const steps = buildDpKvTransferSteps(mode);
  const player = useKvPlayback(steps.length, 4, 2000);
  const { state, label, caption } = steps[player.frame];
  return (
    <InteractiveFigure
      title={title}
      label="Pull 与 Push 模式下的 KV 传输与源块释放"
      caption={caption}
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setMode('pull');
        player.reset();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 KV 传输方式"
          value={mode}
          onChange={(next) => {
            player.pause();
            setMode(next);
          }}
          options={[
            { id: 'pull', label: 'Pull（D 读）' },
            { id: 'push', label: 'Push（P 写）' },
          ]}
        />
      }
      controls={
        <>
          <div className="wisp-tl-bar">
            <div className="wisp-tl-bar__left">
              <Segmented
                ariaLabel="选择传输阶段"
                value={String(state.phase)}
                onChange={(v) => {
                  const first = steps.findIndex((s) => s.state.phase === Number(v));
                  const next = steps.findIndex((s) => s.state.phase > Number(v));
                  player.preview(first, (next < 0 ? steps.length : next) - 1);
                }}
                options={phases.map((label, i) => ({ id: String(i), label }))}
              />
            </div>
          </div>
          <KvStepper player={player}>{label}</KvStepper>
        </>
      }
    >
      <TransferStage state={state} exchanging={player.frame === 2} />
    </InteractiveFigure>
  );
}

export default DpKvTransferInteractive;
