import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, test } from "node:test";
import { type PartSource, uploadSessionParts } from "../src/features/room/common/utils/uploadSession";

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
