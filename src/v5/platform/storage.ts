// 存档走平台存储：网页 localStorage，微信 wx.*StorageSync（带 v5: 前缀）。
// meta/profile.ts 的 Storage 接口与 PlatformAdapter.storage 同形，这里只做显式适配，不改 meta。
import type { Storage } from '../meta/profile.js';
import type { PlatformAdapter } from './types.js';

export function profileStorage(platform: Pick<PlatformAdapter, 'storage'>): Storage {
  const { storage } = platform;
  return {
    get: key => storage.get(key),
    set: (key, value) => storage.set(key, value),
    remove: key => storage.remove(key),
  };
}
