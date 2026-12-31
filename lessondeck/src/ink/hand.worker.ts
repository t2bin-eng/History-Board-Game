import { runHandJob, type HandJob } from "./handWork";

self.onmessage = (e: MessageEvent<{ id: number; job: HandJob }>) => {
  (self as unknown as { postMessage: (m: unknown) => void }).postMessage({ id: e.data.id, answer: runHandJob(e.data.job) });
};
