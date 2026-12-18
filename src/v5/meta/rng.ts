// 外层用的确定性小工具：整数混合、字符串哈希、计数器随机、存档校验和。不依赖内核，状态是普通数字，便于快照与回放。

export function mix32(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return (n ^ (n >>> 15)) >>> 0;
}

/** FNV-1a 32 位字符串哈希。 */
export function hashStr(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** 把若干数字/字符串合成一个 32 位种子。 */
export function seedOf(...parts: (number | string)[]) {
  let h = 0x2545f491;
  for (const p of parts) h = mix32(h ^ (typeof p === 'number' ? p >>> 0 : hashStr(p)));
  return h >>> 0;
}

/** 计数器随机：同 (seed, n) 永远得同一个 [0,1) 值。 */
export const randAt = (seed: number, n: number) => mix32((seed + Math.imul(n + 1, 0x9e3779b9)) >>> 0) / 0x1_0000_0000;

/** 带计数器的随机源：状态只有 {seed, n} 两个数字。 */
export interface Counter { seed: number; n: number }
export const next = (c: Counter) => randAt(c.seed, c.n++);

export function pickWeighted<T>(c: Counter, list: readonly T[], weight: (t: T) => number): T | undefined {
  const total = list.reduce((a, t) => a + Math.max(0, weight(t)), 0);
  if (!(total > 0)) return undefined;
  let p = next(c) * total;
  for (const t of list) { p -= Math.max(0, weight(t)); if (p < 0) return t; }
  return list[list.length - 1];
}

export function shuffled<T>(c: Counter, list: readonly T[]) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next(c) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** 规范化 JSON（键排序、去 undefined），用于校验和与回放比对。 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const r = value as Record<string, unknown>;
    return '{' + Object.keys(r).sort().filter(k => r[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(r[k])).join(',') + '}';
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  return JSON.stringify(value) ?? 'null';
}

export const checksum = (value: unknown) => hashStr('yz5|' + canonical(value)).toString(16).padStart(8, '0');
