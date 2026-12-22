import { api, API_BASE_URL } from "@/services/api-client";
import { useAuthStore } from "@/stores/auth-store";

export class SseStreamError extends Error {
  readonly status: number;
  readonly nonRetryable: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = "SseStreamError";
    this.status = status;
    this.nonRetryable = status === 401 || status === 403 || status === 404;
  }
}

export function isNonRetryableSseError(error: unknown): boolean {
  return error instanceof SseStreamError && error.nonRetryable;
}

export function nextSseReconnectDelay(attempt: number, baseMs = 3000, maxMs = 30_000): number {
  return Math.min(maxMs, baseMs * 2 ** Math.min(Math.max(0, attempt), 4));
}

export function resolveProjectApiUrl(path: string): string {
  const base = API_BASE_URL.startsWith("http")
    ? API_BASE_URL
    : `${window.location.origin}${API_BASE_URL}`;
  return `${base}${path}`;
}

export async function openAuthenticatedSseStream(
  url: string,
  options: { signal?: AbortSignal; label: string },
): Promise<Response> {
  const fetchWithCurrentToken = () => {
    const token = useAuthStore.getState().tokens?.accessToken;
    return fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: options.signal,
    });
  };

  const prevToken = useAuthStore.getState().tokens?.accessToken;
  let response = await fetchWithCurrentToken();

  if (response.status === 401 && !options.signal?.aborted) {
    try {
      await api.get("/auth/me", { signal: options.signal });
    } catch {
      throw new SseStreamError(`${options.label} failed with status 401`, 401);
    }
    const nextToken = useAuthStore.getState().tokens?.accessToken;
    if (!nextToken || nextToken === prevToken) {
      throw new SseStreamError(`${options.label} failed with status 401`, 401);
    }
    response = await fetchWithCurrentToken();
  }

  if (!response.ok || !response.body) {
    throw new SseStreamError(`${options.label} failed with status ${response.status}`, response.status);
  }
  return response;
}
