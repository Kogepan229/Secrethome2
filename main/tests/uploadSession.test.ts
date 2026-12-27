import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { hashUploadFiles, type UploadHashInput, type UploadHashMessage } from "../src/features/room/common/utils/uploadHash";
import {
  describeUploadFiles,
  getVideoPartSources,
  type PartSource,
  uploadSessionParts,
  VIDEO_CHUNK_SIZE,
} from "../src/features/room/common/utils/uploadSession";

class UploadRequest {
  static sent: UploadRequest[] = [];
  static aborted: UploadRequest[] = [];
  upload: { onprogress?: (event: { loaded: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  status = 0;
  responseText = "";
  url = "";
  pending = false;

  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send() {
    this.pending = true;
    UploadRequest.sent.push(this);
  }
  abort() {
    if (!this.pending) return;
    this.pending = false;
    UploadRequest.aborted.push(this);
    this.onabort?.();
  }
  fail() {
    this.pending = false;
    this.onerror?.();
  }
  complete() {
    this.pending = false;
    this.status = 204;
    this.onload?.();
  }
}

const originalXHR = globalThis.XMLHttpRequest;
beforeEach(() => {
  UploadRequest.sent = [];
  UploadRequest.aborted = [];
  globalThis.XMLHttpRequest = UploadRequest as unknown as typeof XMLHttpRequest;
});
afterEach(() => {
  globalThis.XMLHttpRequest = originalXHR;
});

const sources: PartSource[] = Array.from({ length: 10 }, (_, index) => ({
  part: { id: `part${index}`, kind: "video_chunk", index, clientId: "video", expectedSize: 1 },
  data: new Blob(["x"]),
}));

test("video hashing and slicing agree on the 8 MiB chunk boundary", async () => {
  const first = new Uint8Array(8 * 1024 * 1024).fill(0x61);
  const remainder = new Uint8Array([0x62]);
  const video = new File([first, remainder], "video.mp4", { type: "video/mp4" });
  const thumbnail = new File(["thumbnail"], "thumbnail.png", { type: "image/png" });
  const progress: number[] = [];
  const [descriptor, thumbnailDescriptor] = await hashUploadFiles(
    [{ file: video, partSize: VIDEO_CHUNK_SIZE }, { file: thumbnail }],
    (percent) => progress.push(percent),
  );
  const uploadParts = getVideoPartSources(
    {
      id: "session",
      contentId: "content",
      state: "uploading",
      expiresAt: "",
      parts: [first, remainder].map((bytes, index) => ({
        id: `part${index}`,
        kind: "video_chunk",
        index,
        clientId: "video",
        expectedSize: bytes.length,
      })),
    },
    video,
  );

  assert.equal(descriptor.sha256, createHash("sha256").update(first).update(remainder).digest("hex"));
  const uploadedHashes = await Promise.all(
    uploadParts.map(async ({ data }) =>
      createHash("sha256")
        .update(await data.bytes())
        .digest("hex"),
    ),
  );
  assert.deepEqual(
    uploadParts.map(({ data }) => data.size),
    [first.length, remainder.length],
  );
  assert.deepEqual(uploadedHashes, descriptor.partSha256);
  assert.equal(thumbnailDescriptor.partSha256, undefined);
  assert.equal(thumbnailDescriptor.sha256, createHash("sha256").update("thumbnail").digest("hex"));
  assert.ok(progress.some((percent) => percent > 0 && percent < 100));
  assert.equal(progress.at(-1), 100);
});

test("cancelling preparation terminates the worker after forwarding progress", async (context) => {
  class HashWorker {
    static instance: HashWorker;
    onmessage: ((event: { data: UploadHashMessage }) => void) | null = null;
    inputs: UploadHashInput[] = [];
    terminated = false;

    constructor() {
      HashWorker.instance = this;
    }
    postMessage(inputs: UploadHashInput[]) {
      this.inputs = inputs;
    }
    terminate() {
      this.terminated = true;
    }
  }
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: HashWorker });
  context.after(() => {
    if (originalWorker) Object.defineProperty(globalThis, "Worker", originalWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
  });
  const file = new File(["video"], "video.mp4", { type: "video/mp4" });
  const controller = new AbortController();
  const progress: number[] = [];
  const prepared = describeUploadFiles([file], file, (percent) => progress.push(percent), controller.signal);
  const worker = HashWorker.instance;
  assert.deepEqual(worker.inputs, [{ file, partSize: VIDEO_CHUNK_SIZE }]);
  worker.onmessage?.({ data: { type: "progress", percent: 30 } });
  controller.abort();
  await assert.rejects(prepared, { name: "AbortError" });
  assert.deepEqual(progress, [30]);
  assert.ok(worker.terminated);
  assert.equal(worker.onmessage, null);
});

test("a failed part stops new work and aborts all in-flight requests before rejecting", async () => {
  const progress: number[] = [];
  const upload = uploadSessionParts("session", sources, (value) => progress.push(value));
  const rejected = assert.rejects(upload, /送信に失敗/);
  for (let attempt = 0; attempt < 3; attempt++) {
    const request = UploadRequest.sent.find((request) => request.pending && request.url.endsWith("/part0"));
    assert.ok(request);
    request.fail();
    await setImmediate();
  }
  await rejected;
  assert.equal(UploadRequest.sent.length, 7); // Five initial requests + two retries.
  assert.equal(UploadRequest.aborted.length, 4);
  assert.ok(UploadRequest.sent.every((request) => !request.pending));
  assert.ok(!progress.includes(100));
  await setImmediate();
  assert.equal(UploadRequest.sent.length, 7);
});

test("navigation abort cancels every request without retrying or starting another part", async () => {
  const controller = new AbortController();
  const upload = uploadSessionParts("session", sources, () => {}, controller.signal);
  const rejected = assert.rejects(upload, { name: "AbortError" });
  controller.abort();
  await rejected;
  assert.equal(UploadRequest.sent.length, 5);
  assert.equal(UploadRequest.aborted.length, 5);
});

test("successful uploads respect the concurrency limit and finish at 100 percent", async () => {
  let progress = 0;
  const upload = uploadSessionParts("session", sources, (value) => {
    progress = value;
  });
  for (let completed = 0; completed < sources.length; completed++) {
    const pending = UploadRequest.sent.filter((request) => request.pending);
    assert.ok(pending.length > 0 && pending.length <= 5);
    pending[0].complete();
    await setImmediate();
  }
  await upload;
  assert.equal(UploadRequest.sent.length, 10);
  assert.equal(UploadRequest.aborted.length, 0);
  assert.equal(progress, 100);
});

test("resuming sends only missing parts and includes stored bytes in progress", async () => {
  const [first, second] = sources;
  const progress: number[] = [];
  const upload = uploadSessionParts("session", [{ ...first, part: { ...first.part, stored: true } }, second], (value) =>
    progress.push(value),
  );
  assert.deepEqual(progress, [50]);
  assert.equal(UploadRequest.sent.length, 1);
  assert.ok(UploadRequest.sent[0].url.endsWith("/part1"));
  UploadRequest.sent[0].complete();
  await upload;
  assert.equal(progress.at(-1), 100);
});
