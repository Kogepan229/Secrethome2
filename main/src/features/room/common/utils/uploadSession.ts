import { createSHA256 } from "hash-wasm";
import { HTTPError } from "ky";
import { fileApi, getFileApiUrl } from "@/utils/api";

export const VIDEO_CHUNK_SIZE = 2 * 1024 * 1024;
const UPLOAD_CONCURRENCY = 5;

export type UploadOperation = "create" | "update";
export type UploadPartKind = "video_chunk" | "thumbnail" | "image";
export type UploadSessionState = "uploading" | "queued" | "processing" | "completed" | "failed" | "cancelled";

export type UploadFileDescriptor = {
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
  partSha256?: string[];
};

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

export async function calculateFileSha256(file: Blob): Promise<string> {
  const hash = await createSHA256();
  await file.stream().pipeTo(
    new WritableStream<Uint8Array<ArrayBufferLike>>({
      write(chunk) {
        hash.update(chunk);
      },
    }),
  );
  return hash.digest("hex");
}

export async function describeFile(file: File): Promise<UploadFileDescriptor> {
  return {
    name: file.name,
    mimeType: file.type,
    size: file.size,
    sha256: await calculateFileSha256(file),
  };
}

export async function describeVideoFile(file: File): Promise<UploadFileDescriptor> {
  const wholeHash = await createSHA256();
  let partHash = await createSHA256();
  let partBytes = 0;
  const partSha256: string[] = [];
  const reader = file.stream().getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    let offset = 0;
    while (offset < value.byteLength) {
      const length = Math.min(VIDEO_CHUNK_SIZE - partBytes, value.byteLength - offset);
      const bytes = value.subarray(offset, offset + length);
      wholeHash.update(bytes);
      partHash.update(bytes);
      partBytes += length;
      offset += length;
      if (partBytes === VIDEO_CHUNK_SIZE) {
        partSha256.push(partHash.digest("hex"));
        partHash = await createSHA256();
        partBytes = 0;
      }
    }
  }
  if (partBytes > 0) partSha256.push(partHash.digest("hex"));
  return {
    name: file.name,
    mimeType: file.type,
    size: file.size,
    sha256: wholeHash.digest("hex"),
    partSha256,
  };
}

export async function createUploadSession(request: CreateUploadSessionRequest): Promise<CreateUploadSessionResponse> {
  return fileApi.post("upload-sessions", { json: request }).json<CreateUploadSessionResponse>();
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
  const transferredByPart = new Map<string, number>();
  let cursor = 0;

  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  let firstError: unknown;
  const worker = async () => {
    try {
      while (!controller.signal.aborted && cursor < sources.length) {
        const source = sources[cursor++];
        await uploadPart(
          sessionId,
          source,
          (bytes) => {
            if (controller.signal.aborted) return;
            transferredByPart.set(source.part.id, bytes);
            const transferred = [...transferredByPart.values()].reduce((sum, value) => sum + value, 0);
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
    // Workers absorb errors until every in-flight XHR has settled.
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, sources.length) }, worker));
    if (firstError) throw firstError;
    controller.signal.throwIfAborted();
    onProgress(100);
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

export async function finalizeUploadSession(sessionId: string): Promise<void> {
  await fileApi.post(`upload-sessions/${sessionId}/finalize`);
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
    const body = await error.response.json<{ message?: string }>().catch(() => null);
    return body?.message ?? `アップロードAPIがエラーを返しました (${error.response.status})`;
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
  // Obtain the ID even if navigation happens during creation, so we can cancel it.
  const session = await createUploadSession(prepared.request);
  try {
    signal.throwIfAborted();
    await uploadSessionParts(session.id, prepared.sources(session), onProgress, signal);
    signal.throwIfAborted();
    await finalizeUploadSession(session.id);
  } catch (error) {
    // uploadSessionParts has stopped all workers before cancellation deletes their files.
    await cancelUploadSession(session.id).catch(() => undefined);
    throw error;
  }
}
