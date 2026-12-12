import { useState } from 'react';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import {
  InteractiveFigure,
  Segmented,
  SvgStage,
  toneFillVar,
  toneStrokeVar,
} from '@/interactive/kit';

export default function BatchBudgetInteractive({ title }: { title?: string }) {
  const [limit, setLimit] = useState('8');
  const budget = Number(limit);
  const player = useKvPlayback(3, 2, 1750);
  const allocated = player.frame === 2 ? budget : player.frame + 1;
  const count = Math.max(0, allocated - 2);
  const operation = ['A 计算 1 个位置', 'B 计算 1 个位置', 'C 处理 ' + count + ' 个输入'][
    player.frame
  ];
  return (
    <InteractiveFigure
      title={title}
      label="两条请求正在生成，第三条请求刚到"
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setLimit('8');
        player.reset();
      }}
      controls={
        <>
          <div className="wisp-tl-bar">
            <span>每轮 token 预算</span>
            <Segmented
              ariaLabel="每轮 token 预算"
              value={limit}
              onChange={(n) => {
                setLimit(n);
                player.preview(0, 2);
              }}
              options={['4', '8', '16'].map((id) => ({ id, label: id }))}
            />
          </div>
          <KvStepper player={player}>{operation}</KvStepper>
        </>
      }
      caption={
        player.frame < 2
          ? '先为正在生成的请求分配预算。已分配 ' +
            allocated +
            ' 个位置，剩余 ' +
            (budget - allocated) +
            ' 个。'
          : 'A 和 B 各计算 1 个位置。C 本轮处理 ' +
            count +
            ' 个输入，剩余 ' +
            (16 - count) +
            ' 个输入留到后续轮次。'
      }
    >
      <div className="kv-compact">
        <b>
          本轮已分配 {allocated} / {budget} 个位置
        </b>
        <div className="kv-compact__grid" data-cols="8">
          {Array.from({ length: budget }, (_, i) => (
            <span
              key={i}
              className="kv-compact__cell"
              data-kind={i >= allocated ? 'empty' : i < 2 ? 'done' : 'active'}
            >
              {i >= allocated ? '' : i === 0 ? 'A' : i === 1 ? 'B' : 'C'}
            </span>
          ))}
        </div>
        <div className="kv-compact__heading">
          <b>C 的 16 个输入</b>
          <span>虚线表示尚未调度</span>
        </div>
        <div className="kv-compact__grid" data-cols="8">
          {Array.from({ length: 16 }, (_, i) => (
            <span key={i} className="kv-compact__cell" data-kind={i < count ? 'active' : 'empty'}>
              {i}
            </span>
          ))}
        </div>
      </div>
      <SvgStage
        width={700}
        height={216}
        ariaLabel={`本轮共 ${budget} 个位置，C 还剩 ${16 - count} 个输入`}
      >
        <text x={16} y={29} className="wisp-svg-title">
          本轮预算已分配 {allocated} / {budget} 个位置
        </text>
        <text x={16} y={125} className="wisp-svg-title">
          C 的 16 个输入，按位置从 0 编号
        </text>
        {Array.from({ length: 16 }, (_, i) => {
          const x = 16 + i * 42;
          const tone = i >= allocated ? 'neutral' : i < 2 ? 'done' : 'active';
          return (
            <g key={i}>
              {i < budget && (
                <>
                  <rect
                    x={x}
                    y={44}
                    width={36}
                    height={40}
                    rx={3}
                    fill={i >= allocated ? 'none' : toneFillVar(tone)}
                    strokeDasharray={i >= allocated ? '4 3' : undefined}
                    className="wisp-svg-fade"
                    stroke={toneStrokeVar(tone)}
                  />
                  <text x={x + 18} y={70} className="wisp-svg-title" textAnchor="middle">
                    {i >= allocated ? '' : i === 0 ? 'A' : i === 1 ? 'B' : 'C'}
                  </text>
                </>
              )}
              <rect
                x={x}
                y={140}
                width={36}
                height={40}
                rx={3}
                fill={i < count ? toneFillVar('active') : 'none'}
                stroke={toneStrokeVar(i < count ? 'active' : 'neutral')}
                strokeDasharray={i < count ? undefined : '4 3'}
              />
              <text x={x + 18} y={166} className="wisp-svg-title" textAnchor="middle">
                {i}
              </text>
            </g>
          );
        })}
        <text x={16} y={205} className="wisp-svg-note">
          蓝色表示请求 C 本轮处理的输入，虚线表示尚未调度的输入。
        </text>
      </SvgStage>
    </InteractiveFigure>
  );
}
