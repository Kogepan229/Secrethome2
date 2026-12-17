import ky from "ky";

export const fileApiBaseUrl = process.env.NEXT_PUBLIC_FILE_API_URL ?? "/file-api";

export function getFileApiUrl(path: string) {
  return `${fileApiBaseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

export const fileApi = ky.create({
  prefix: fileApiBaseUrl,
  retry: 1,
});
