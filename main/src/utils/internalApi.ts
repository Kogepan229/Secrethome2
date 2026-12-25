import "server-only";

export class InternalApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Internal API request failed (HTTP ${status})`);
  }
}

export async function internalApi<T>(path: string, options?: { method: string; body?: unknown }): Promise<T> {
  const base = process.env.BACKEND_INTERNAL_URL ?? "http://127.0.0.1:20080";
  const body = options?.body;
  const response = await fetch(new URL(`/internal${path}`, base), {
    cache: "no-store",
    method: options?.method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = response.status === 409 ? await response.json() : undefined;
    throw new InternalApiError(response.status, error?.code);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export async function optionalInternalApi<T>(path: string, options?: { method: string; body?: unknown }) {
  try {
    return await internalApi<T>(path, options);
  } catch (error) {
    if (error instanceof InternalApiError && error.status === 404) return null;
    throw error;
  }
}
