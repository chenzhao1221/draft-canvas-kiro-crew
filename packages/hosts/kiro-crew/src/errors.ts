import { HostAdapterError } from '@draft-canvas/core';
import { isRecord } from './frames';

/**
 * Maps whatever `useAppApi()` throws to a `HostAdapterError` (design section 7.3):
 * 403 to `permission_denied`, 404 to `session_not_found`, 413 to `payload_too_large`, 429 to
 * `rate_limited` (with `Retry-After` when present), everything else to `host_error`.
 *
 * How the SDK reports a failed request is unverified, so the HTTP status is looked up in the usual places
 * (`status`, `statusCode`, `response.status`) and, as a last resort, in the message text ("HTTP 404").
 */

function numberAt(source: unknown, key: string): number | undefined {
  if (!isRecord(source)) return undefined;
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function httpStatusOf(err: unknown): number | undefined {
  for (const holder of [err, isRecord(err) ? err.response : undefined]) {
    const status = numberAt(holder, 'status') ?? numberAt(holder, 'statusCode');
    if (status !== undefined && status >= 100 && status <= 599) return status;
  }
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const match = /\b(?:HTTP|status)\D{0,12}(4\d\d|5\d\d)\b/i.exec(message);
  return match === null ? undefined : Number(match[1]);
}

function headerOf(holder: unknown, name: string): string | undefined {
  if (!isRecord(holder)) return undefined;
  const headers = holder.headers;
  if (headers === undefined || headers === null) return undefined;
  const get = (headers as { get?: unknown }).get;
  if (typeof get === 'function') {
    const value: unknown = (get as (n: string) => unknown).call(headers, name);
    return typeof value === 'string' ? value : undefined;
  }
  if (isRecord(headers)) {
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === name && typeof value === 'string') return value;
    }
  }
  return undefined;
}

export function retryAfterMsOf(err: unknown): number | undefined {
  const direct = numberAt(err, 'retryAfterMs');
  if (direct !== undefined) return direct;
  const seconds = numberAt(err, 'retryAfter');
  if (seconds !== undefined) return seconds * 1000;
  const header = headerOf(err, 'retry-after') ?? headerOf(isRecord(err) ? err.response : undefined, 'retry-after');
  if (header !== undefined) {
    const parsed = Number(header);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed * 1000;
  }
  return undefined;
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message !== '') return err.message;
  if (typeof err === 'string' && err !== '') return err;
  return 'Kiro Crew request failed';
}

/**
 * The Crew 0.12.2 app-sdk refuses a path the user has not approved before any request is made, with an
 * `AppApiPermissionError` that carries no HTTP status ("[app-sdk] App "x" not permitted to access /path").
 */
function isSdkPermissionError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AppApiPermissionError';
}

export function toHostAdapterError(err: unknown): HostAdapterError {
  if (err instanceof HostAdapterError) return err;
  const message = messageOf(err);
  if (isSdkPermissionError(err)) return new HostAdapterError('permission_denied', message, { cause: err });
  const status = httpStatusOf(err);
  switch (status) {
    case 403:
      return new HostAdapterError('permission_denied', message, { cause: err });
    case 404:
      return new HostAdapterError('session_not_found', message, { cause: err });
    case 413:
      return new HostAdapterError('payload_too_large', message, { cause: err });
    case 429: {
      const retryAfterMs = retryAfterMsOf(err);
      return new HostAdapterError('rate_limited', message, {
        cause: err,
        retryable: true,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      });
    }
    default:
      return new HostAdapterError('host_error', message, { cause: err });
  }
}

/** Error thrown for a `Response`-like result that is not OK. */
export class CrewHttpError extends Error {
  constructor(
    readonly status: number,
    readonly response: unknown,
  ) {
    super(`HTTP ${status}`);
    this.name = 'CrewHttpError';
  }
}

/**
 * `useAppApi()` is expected to resolve to the parsed JSON body. If it hands back a fetch `Response`
 * instead, check `ok` and parse the body here.
 */
export async function unwrapApiResult(result: unknown): Promise<unknown> {
  if (isRecord(result) && typeof result.ok === 'boolean' && typeof result.json === 'function') {
    if (!result.ok) throw new CrewHttpError(typeof result.status === 'number' ? result.status : 500, result);
    return await (result.json as () => Promise<unknown>).call(result);
  }
  return result;
}
