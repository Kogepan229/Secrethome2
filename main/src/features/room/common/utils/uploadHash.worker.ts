/// <reference lib="webworker" />
import { hashUploadFiles, type UploadHashInput, type UploadHashMessage } from "./uploadHash";

const scope = self as unknown as DedicatedWorkerGlobalScope;

function send(message: UploadHashMessage) {
  scope.postMessage(message);
}

scope.addEventListener("message", async ({ data }: MessageEvent<UploadHashInput[]>) => {
  try {
    const descriptors = await hashUploadFiles(data, (percent) => send({ type: "progress", percent }));
    send({ type: "complete", descriptors });
  } catch (error) {
    send({ type: "error", message: error instanceof Error ? error.message : "ファイルを読み取れませんでした" });
  }
});
