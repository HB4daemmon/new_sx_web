// 种子随机：思路沿用 v4b/core/rng.ts（加法计数器 + 整数混合），流状态是普通数字，便于快照。
export interface RngStreams { spawn: number; pouch: number; rails: number }

function mix(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return (n ^ (n >>> 15)) >>> 0;
}

export function createStreams(seed: number): RngStreams {
  return { spawn: mix(seed ^ 0x2a341f91), pouch: mix(seed ^ 0x4ac1bd34), rails: mix(seed ^ 0x201f4452) };
}

export function random(streams: RngStreams, key: keyof RngStreams) {
  streams[key] = (streams[key] + 0x9e3779b9) >>> 0;
  return mix(streams[key]) / 0x1_0000_0000;
}

/** 与种子无关的独立小随机（bot 手抖等），返回闭包。 */
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function stateHash(value: unknown): string {
  const canonical = (item: unknown): string => {
    if (Array.isArray(item)) return '[' + item.map(canonical).join(',') + ']';
    if (item !== null && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      return '{' + Object.keys(record).sort().filter(key => record[key] !== undefined)
        .map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
    }
    if (typeof item === 'number') return Number.isFinite(item) ? item.toPrecision(12) : 'null';
    return JSON.stringify(item) ?? 'null';
  };
  let hash = 0x811c9dc5;
  const json = canonical(value);
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
