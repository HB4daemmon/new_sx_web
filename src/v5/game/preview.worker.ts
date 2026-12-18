import { fullLine, type AimRequest } from './aim.js';

self.onmessage = ({ data }: MessageEvent<AimRequest & { id: number }>) => {
  self.postMessage({ id: data.id, line: fullLine(data) });
};
