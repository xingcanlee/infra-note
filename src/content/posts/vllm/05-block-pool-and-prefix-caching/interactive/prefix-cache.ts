// The example uses one full-attention group with whole-block local hits.
export const blockSize = 4;
export const pages = [7, 1, 3] as const;
export const prompt = 'abcdefghijkl';

export interface Example {
  length: number;
  change: 'none' | 'first' | 'second';
  differentSalt: boolean;
  evicted: boolean;
  budget: number;
}

export const initialExample: Example = {
  length: 12,
  change: 'none',
  differentSalt: false,
  evicted: false,
  budget: 3,
};

export function compareRequests({ length, change, differentSalt, evicted, budget }: Example) {
  if (!Number.isInteger(budget) || budget < 1) throw new RangeError('budget must be positive');
  const tokens = (prompt + 'm').slice(0, length).split('');
  if (change !== 'none') tokens[change === 'first' ? 0 : blockSize] = 'X';

  const diff = tokens.findIndex((token, pos) => token !== prompt[pos]);
  const common = diff === -1 ? length : diff;
  // Digest equality depends on the whole history, before eviction and the final-token limit.
  const sameDigest = pages.map((_, i) => !differentSalt && common >= (i + 1) * blockSize);
  const resident = (pages.length - Number(evicted)) * blockSize;
  // Reserve at least one forward position for logits, then align to whole blocks.
  const limit = differentSalt ? 0 : Math.min(common, length - 1);
  const reusable = Math.floor(limit / blockSize) * blockSize;
  const hit = Math.min(reusable, resident);
  const evictionReducedHit = hit < reusable;
  const rounds = [];
  for (let start = hit; start < length; start += budget) {
    const end = Math.min(start + budget, length);
    rounds.push({
      start,
      count: end - start,
      newBlocks: Math.ceil(end / blockSize) - Math.ceil(start / blockSize),
    });
  }

  let reason: string;
  if (differentSalt) reason = '两条请求的 cache_salt 不同，第一块就不能共用。后面的块也都要重算。';
  else if (diff === 0) reason = '第一个字母变了。后续位置的上下文随之改变，整段输入都要重新计算。';
  else if (diff === blockSize) reason = '第二块开头换成了 X。第一块还能用，从 X 开始都要重新算。';
  else if (evictionReducedHit) reason = 'P3 的旧内容已经被覆盖。P7 和 P1 还在，B 从位置 8 接着算。';
  else if (evicted && length > resident)
    reason = `即使 P3 还在，末位也要重算，按整块仍只能跳过 ${hit} 个 token。`;
  else if (length % blockSize === 0)
    reason = `要预测下一个 token，最后一个 token 还得算。最多跳过 ${length - 1} 个，按整块算只能跳过 ${hit} 个。`;
  else
    reason = `前 ${hit} 个 token刚好填满 ${hit / blockSize} 块。只需计算最后一个 token，就能得到预测下一个 token 的 logits。`;
  return { tokens, sameDigest, hit, evictionReducedHit, reason, rounds };
}
