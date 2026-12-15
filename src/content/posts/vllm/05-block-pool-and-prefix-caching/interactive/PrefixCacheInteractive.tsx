import { useState } from 'react';
import { InteractiveFigure, Segmented, Tex } from '@/interactive/kit';
import {
  blockSize,
  compareRequests,
  initialExample,
  pages,
  prompt,
  type Example,
} from './prefix-cache';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import './prefix-cache.css';

const lengths = [8, 9, 12, 13].map((n) => ({ id: String(n), label: String(n) }));

export default function PrefixCacheInteractive({
  title = '图 2：整块命中与前缀摘要的变化',
}: {
  title?: string;
}) {
  const [input, setInput] = useState(initialExample);
  const { length, change, evicted, differentSalt, budget } = input;
  const { tokens, sameDigest, hit, evictionReducedHit, reason, rounds } = compareRequests(input);
  const player = useKvPlayback(pages.length, 2, 1850);
  const patch = (next: Partial<Example>) => {
    setInput((prev) => ({ ...prev, ...next }));
    if (next.budget === undefined) player.preview(0, pages.length - 1);
  };
  const start = player.frame * blockSize;
  const page = 'P' + pages[player.frame];
  const detail =
    start >= length
      ? '请求 B 无对应输入'
      : start < hit
        ? '命中，跳过位置 ' + start + ' 到 ' + (start + blockSize - 1)
        : differentSalt
          ? 'cache_salt 不同，无法共享'
          : change !== 'none'
            ? tokens[start] === 'X'
              ? '位置 ' + start + ' 的输入不同'
              : '前面的输入不同，需重新计算'
            : evicted && player.frame === pages.length - 1
              ? evictionReducedHit
                ? '物理块已被覆盖'
                : '末位必须重算，淘汰不改变命中数'
              : '包含最后一个输入，需重新计算';
  return (
    <InteractiveFigure
      title={title}
      label="对照两次输入，查看哪些位置可以复用"
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setInput(initialExample);
        player.reset();
      }}
      controls={
        <KvStepper player={player}>
          {page} · {detail}
        </KvStepper>
      }
      caption={
        rounds.some((row) => !row.newBlocks)
          ? '展开分轮明细，找一找哪一轮只填了尾块的空位。那一轮有计算，却没有申请新块。'
          : '命中后可以跳过前缀的前向计算。处理后续 token 时，Attention 仍要读取前缀的 K/V。'
      }
    >
      <div className="kv-compare">
        <div className="kv-compare__opts">
          <div>
            <span>请求 B 长度</span>
            <Segmented
              ariaLabel="B 的输入长度"
              value={String(length)}
              options={lengths}
              onChange={(n) => patch({ length: Number(n) })}
            />
          </div>
          <div>
            <span>修改输入</span>
            <Segmented
              ariaLabel="更改 B 的输入"
              value={change}
              options={[
                { id: 'none', label: '不改' },
                { id: 'first', label: '位置 0' },
                { id: 'second', label: '位置 4' },
              ]}
              onChange={(value) => patch({ change: value })}
            />
          </div>
          <div className="kv-compare__checks">
            <label>
              <input
                type="checkbox"
                checked={differentSalt}
                onChange={(e) => patch({ differentSalt: e.target.checked })}
              />
              更换 cache_salt
            </label>
            <label>
              <input
                type="checkbox"
                checked={evicted}
                onChange={(e) => patch({ evicted: e.target.checked })}
              />
              淘汰 P3
            </label>
          </div>
        </div>
        <div className="kv-compare__blocks">
          {pages.map((p, i) => {
            const start = i * blockSize;
            const count = Math.max(0, Math.min(blockSize, length - start));
            const cached = start < hit;
            const gone = evicted && i === pages.length - 1;
            return (
              <button
                key={p}
                type="button"
                className="kv-compare__pair"
                aria-pressed={player.frame === i}
                aria-label={`检查 P${p}，${count === 0 ? '无输入' : cached ? '复用' : '重新计算'}`}
                onClick={() => player.seek(i)}
              >
                <span>{gone ? `P${p} 已淘汰` : `A · P${p}`}</span>
                <div className="kv-compare__strip" data-type={gone ? 'gone' : 'source'}>
                  {prompt
                    .slice(start, start + blockSize)
                    .split('')
                    .map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                </div>
                <span>{count === 0 ? 'B · 无输入' : cached ? 'B · P' + p : 'B · 新块'}</span>
                <div className="kv-compare__strip" data-type={cached ? 'hit' : 'compute'}>
                  {Array.from({ length: blockSize }, (_, j) => {
                    const t = tokens[start + j];
                    return (
                      <span
                        key={j}
                        data-changed={t === 'X' || undefined}
                        data-empty={!t || undefined}
                      >
                        {t ?? '·'}
                      </span>
                    );
                  })}
                </div>
                <span className="kv-compare__digest">
                  {count === blockSize ? (
                    <Tex tex={`h'_${i} ${sameDigest[i] ? '=' : '\\ne'} h_${i}`} />
                  ) : count ? (
                    '未满整块'
                  ) : (
                    '无摘要'
                  )}
                </span>
                <b>{!count ? '空' : cached ? '复用 ' + count + ' 个' : '计算 ' + count + ' 个'}</b>
              </button>
            );
          })}
        </div>
        {length > prompt.length && (
          <div className="kv-compare__tail">请求 B 的位置 12 是 m，写入第四块的第一格。</div>
        )}
        <div className="kv-compare__result" aria-live="polite">
          <strong>
            复用 {hit} 个，还要算 {length - hit} 个
          </strong>
          <span>{reason}</span>
        </div>
        <details className="kv-compare__rounds">
          <summary>分轮明细（共 {rounds.length} 轮）</summary>
          <div className="kv-compare__limit">
            每轮最多算{' '}
            <Segmented
              ariaLabel="每轮最多计算的 token 数"
              value={String(budget)}
              options={[
                { id: '3', label: '3 个' },
                { id: '16', label: '16 个' },
              ]}
              onChange={(v) => patch({ budget: Number(v) })}
            />
          </div>
          <table>
            <thead>
              <tr>
                <th>轮次</th>
                <th>写入位置</th>
                <th>计算量</th>
                <th>新增块</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map(({ start, count, newBlocks }, i) => (
                <tr key={start}>
                  <td>{i + 1}</td>
                  <td>{count === 1 ? start : start + '–' + (start + count - 1)}</td>
                  <td>{count} 个</td>
                  <td>{newBlocks} 块</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </InteractiveFigure>
  );
}
