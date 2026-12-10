export interface RngStreams {
  mapStream: number;
  lootStream: number;
  combatStream: number;
}

function mix(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return (n ^ (n >>> 15)) >>> 0;
}

export function createStreams(seed: number): RngStreams {
  return {
    mapStream: mix(seed ^ 0x2a341f91),
    lootStream: mix(seed ^ 0x4ac1bd34),
    combatStream: mix(seed ^ 0x201f4452),
  };
}

export function random(streams: RngStreams, key: keyof RngStreams) {
  streams[key] = (streams[key] + 0x9e3779b9) >>> 0;
  return mix(streams[key]) / 0x1_0000_0000;
}

export function pick<T>(list: readonly T[], streams: RngStreams, key: keyof RngStreams): T | undefined {
  return list.length ? list[Math.floor(random(streams, key) * list.length)] : undefined;
}

export function stateHash(value: unknown): string {
  const canonical = (item: unknown): string => {
    if (Array.isArray(item)) return '[' + item.map(canonical).join(',') + ']';
    if (item !== null && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      return '{' + Object.keys(record).sort().filter(key => record[key] !== undefined)
        .map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
    }
    return JSON.stringify(item) ?? 'null';
  };
  let hash = 0x811c9dc5;
  const json = canonical(value);
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
