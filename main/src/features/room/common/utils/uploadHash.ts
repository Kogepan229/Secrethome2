import { createSHA256 } from "hash-wasm";

export type UploadFileDescriptor = {
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
  partSha256?: string[];
};

export type UploadHashInput = { file: File; partSize?: number };

export type UploadHashMessage =
  { type: "progress"; percent: number } | { type: "complete"; descriptors: UploadFileDescriptor[] } | { type: "error"; message: string };

export async function hashUploadFiles(inputs: UploadHashInput[], onProgress: (percent: number) => void) {
  const totalBytes = inputs.reduce((total, { file }) => total + file.size, 0);
  const wholeHash = await createSHA256();
  const partHash = inputs.some(({ partSize }) => partSize) ? await createSHA256() : undefined;
  const descriptors: UploadFileDescriptor[] = [];
  let processedBytes = 0;
  let lastPercent = 0;

  for (const { file, partSize } of inputs) {
    const partSha256: string[] = [];
    let partBytes = 0;
    wholeHash.init();
    partHash?.init();
    await file.stream().pipeTo(
      new WritableStream<Uint8Array<ArrayBufferLike>>({
        write(bytes) {
          wholeHash.update(bytes);
          if (partHash && partSize) {
            for (let offset = 0; offset < bytes.byteLength; ) {
              const length = Math.min(partSize - partBytes, bytes.byteLength - offset);
              partHash.update(bytes.subarray(offset, offset + length));
              partBytes += length;
              offset += length;
              if (partBytes === partSize) {
                partSha256.push(partHash.digest("hex"));
                partHash.init();
                partBytes = 0;
              }
            }
          }
          processedBytes += bytes.byteLength;
          const percent = Math.floor((processedBytes / totalBytes) * 100);
          if (percent > lastPercent) {
            lastPercent = percent;
            onProgress(percent);
          }
        },
      }),
    );
    if (partHash && partBytes > 0) partSha256.push(partHash.digest("hex"));
    descriptors.push({
      name: file.name,
      mimeType: file.type,
      size: file.size,
      sha256: wholeHash.digest("hex"),
      ...(partSize ? { partSha256 } : {}),
    });
  }
  return descriptors;
}
