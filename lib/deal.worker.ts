import { runTask, type WorkerRequest } from "./workerTasks";

self.onmessage = (e: MessageEvent<{ id: number; req: WorkerRequest }>) => {
  self.postMessage({ id: e.data.id, result: runTask(e.data.req) });
};
