import { HTTPError } from "ky";
import { fileApi, getFileApiUrl } from "@/utils/api";
import type { UploadFileDescriptor, UploadHashInput, UploadHashMessage } from "./uploadHash";

export const VIDEO_CHUNK_SIZE = 8 * 1024 * 1024;
const UPLOAD_CONCURRENCY = 5;
const SESSION_POST_RETRY = { limit: 1, methods: ["post"], retryOnTimeout: true };

export type UploadOperation = "create" | "update";
export type UploadPartKind = "video_chunk" | "thumbnail" | "image";
export type UploadSessionState = "uploading" | "queued" | "processing" | "completed" | "failed" | "cancelled";

export type ImageManifestRequest = { kind: "existing"; assetId: string } | { kind: "upload"; clientId: string; file: UploadFileDescriptor };

export type CreateUploadSessionRequest = {
  operation: UploadOperation;
  roomId: string;
  contentId?: string;
  title: string;
  description?: string | null;
  tagIds: string[];
  media:
    | { type: "video"; source?: UploadFileDescriptor; thumbnail?: UploadFileDescriptor }
    | { type: "image"; manifest: ImageManifestRequest[] };
};

export type UploadPart = {
  id: string;
  kind: UploadPartKind;
  index: number;
  clientId: string | null;
  expectedSize: number;
  stored?: boolean;
};

export type CreateUploadSessionResponse = {
  id: string;
  contentId: string;
  state: UploadSessionState;
  expiresAt: string;
  parts: UploadPart[];
};

export type UploadSessionStatus = {
  id: string;
  operation: UploadOperation;
  roomId: string;
  contentId: string;
  mediaType: "video" | "image";
  title: string;
  state: UploadSessionState;
  phase: string;
  progress: number;
  error: { code: string; message: string } | null;
  retryable: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PartSource = { part: UploadPart; data: Blob };

async function uploadPart(
  sessionId: string,
  source: PartSource,
  onTransferred: (bytes: number) => void,
  signal: AbortSignal,
): Promise<void> {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    let insufficientStorage = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        const abort = () => request.abort();
        const cleanup = () => signal.removeEventListener("abort", abort);
        signal.addEventListener("abort", abort, { once: true });
        request.open("PUT", getFileApiUrl(`upload-sessions/${sessionId}/parts/${source.part.id}`));
        request.setRequestHeader("content-type", "application/octet-stream");
        request.upload.onprogress = (event) => onTransferred(event.loaded);
        request.onload = () => {
          cleanup();
          if (request.status >= 200 && request.status < 300) {
            onTransferred(source.part.expectedSize);
            resolve();
            return;
          }
          let message = `アップロードAPIがエラーを返しました (${request.status})`;
          try {
            const body = JSON.parse(request.responseText) as { message?: string };
            if (body.message) message = body.message;
          } catch {
            // JSONでないエラー本文はステータスだけを表示する。
          }
          insufficientStorage = request.status === 507;
          reject(new Error(message));
        };
        request.onerror = () => {
          cleanup();
          reject(new Error("ファイルの送信に失敗しました"));
        };
        request.onabort = () => {
          cleanup();
          reject(signal.reason ?? new DOMException("送信を中止しました", "AbortError"));
        };
        request.send(source.data);
      });
      return;
    } catch (error) {
      signal.throwIfAborted();
      lastError = error instanceof Error ? error : new Error("partの送信に失敗しました");
      if (insufficientStorage) throw lastError;
      onTransferred(0);
    }
  }
  throw lastError ?? new Error("partの送信に失敗しました");
}

export async function describeUploadFiles(
  files: readonly File[],
  video: File | undefined,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<Map<File, UploadFileDescriptor>> {
  signal.throwIfAborted();
  if (files.length === 0) return new Map();

  const inputs: UploadHashInput[] = files.map((file) => ({ file, partSize: file === video ? VIDEO_CHUNK_SIZE : undefined }));
  const worker = new Worker(new URL("./uploadHash.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    function cleanup() {
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }

    function fail(error: unknown) {
      cleanup();
      reject(error);
    }

    function abort() {
      fail(signal.reason);
    }

    worker.onmessage = ({ data }: MessageEvent<UploadHashMessage>) => {
      switch (data.type) {
        case "progress":
          onProgress(data.percent);
          break;
        case "complete":
          cleanup();
          resolve(new Map(files.map((file, index) => [file, data.descriptors[index]])));
          break;
        case "error":
          fail(new Error(data.message));
          break;
      }
    };
    worker.onerror = () => fail(new Error("アップロードの準備に失敗しました"));
    worker.onmessageerror = () => fail(new Error("アップロード準備の結果を受け取れませんでした"));
    signal.addEventListener("abort", abort, { once: true });

    try {
      worker.postMessage(inputs);
    } catch (error) {
      fail(error);
    }
  });
}

export async function createUploadSession(request: CreateUploadSessionRequest): Promise<CreateUploadSessionResponse> {
  return fileApi
    .post("upload-sessions", { json: { ...request, resume: true }, retry: SESSION_POST_RETRY })
    .json<CreateUploadSessionResponse>();
}

export function getVideoPartSources(session: CreateUploadSessionResponse, video?: File, thumbnail?: File): PartSource[] {
  return session.parts.map((part) => {
    if (part.kind === "video_chunk" && video) {
      const start = part.index * VIDEO_CHUNK_SIZE;
      return { part, data: video.slice(start, start + part.expectedSize) };
    }
    if (part.kind === "thumbnail" && thumbnail) {
      return { part, data: thumbnail };
    }
    throw new Error(`アップロード元が見つかりません: ${part.kind}:${part.index}`);
  });
}

export function getImagePartSources(session: CreateUploadSessionResponse, filesByClientId: ReadonlyMap<string, File>): PartSource[] {
  return session.parts.map((part) => {
    const file = part.clientId ? filesByClientId.get(part.clientId) : undefined;
    if (part.kind !== "image" || !file) {
      throw new Error(`画像アップロード元が見つかりません: ${part.clientId ?? part.id}`);
    }
    return { part, data: file };
  });
}

export async function uploadSessionParts(
  sessionId: string,
  sources: PartSource[],
  onProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  if (sources.length === 0) {
    onProgress(100);
    return;
  }
  const totalBytes = sources.reduce((sum, source) => sum + source.part.expectedSize, 0);
  const pendingSources = sources.filter(({ part }) => !part.stored);
  const storedBytes = totalBytes - pendingSources.reduce((sum, source) => sum + source.part.expectedSize, 0);
  const transferredByPart = new Map<string, number>();
  let cursor = 0;

  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  let firstError: unknown;
  const worker = async () => {
    try {
      while (!controller.signal.aborted && cursor < pendingSources.length) {
        const source = pendingSources[cursor++];
        await uploadPart(
          sessionId,
          source,
          (bytes) => {
            if (controller.signal.aborted) return;
            transferredByPart.set(source.part.id, bytes);
            const transferred = [...transferredByPart.values()].reduce((sum, value) => sum + value, storedBytes);
            onProgress(Math.min(100, Math.round((transferred / totalBytes) * 100)));
          },
          controller.signal,
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        firstError = error;
        controller.abort(error);
      }
    }
  };

  try {
    if (storedBytes > 0 && pendingSources.length > 0) {
      onProgress(Math.round((storedBytes / totalBytes) * 100));
    }
    // Workers absorb errors until every in-flight XHR has settled.
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, pendingSources.length) }, worker));
    if (firstError) throw firstError;
    controller.signal.throwIfAborted();
    onProgress(100);
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

export async function finalizeUploadSession(sessionId: string): Promise<void> {
  await fileApi.post(`upload-sessions/${sessionId}/finalize`, { retry: SESSION_POST_RETRY });
}

export async function cancelUploadSession(sessionId: string): Promise<void> {
  await fileApi.delete(`upload-sessions/${sessionId}`);
}

export async function getUploadSessions(roomId: string): Promise<UploadSessionStatus[]> {
  return fileApi.get("upload-sessions", { searchParams: { roomId, limit: 20 } }).json<UploadSessionStatus[]>();
}

export async function retryUploadSession(sessionId: string): Promise<void> {
  await fileApi.post(`upload-sessions/${sessionId}/retry`);
}

export async function getUploadErrorMessage(error: unknown): Promise<string> {
  if (error instanceof HTTPError) {
    const body = error.data as { message?: unknown } | undefined;
    return typeof body?.message === "string" ? body.message : `アップロードAPIがエラーを返しました (${error.response.status})`;
  }
  return error instanceof Error ? error.message : "不明なエラーが発生しました";
}

export type PreparedUpload = {
  request: CreateUploadSessionRequest;
  sources: (session: CreateUploadSessionResponse) => PartSource[];
};

export async function runUploadSession(
  prepared: PreparedUpload,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const session = await createUploadSession(prepared.request);
  signal.throwIfAborted();
  await uploadSessionParts(session.id, prepared.sources(session), onProgress, signal);
  signal.throwIfAborted();
  await finalizeUploadSession(session.id);
}
