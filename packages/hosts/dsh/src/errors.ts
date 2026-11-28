import { HostAdapterError } from '@draft-canvas/core';

/**
 * Maps a DSH `RemoteFailure` (`{ code, message }`, returned as a value, DV-2) to a `HostAdapterError`
 * (REQ-14.1). Classification reads `code` only. The message is copied into the adapter error, never
 * parsed for meaning.
 */

const PERMISSION_DENIED = new Set(['remote-access/denied']);
const NOT_CONNECTED = new Set(['gateway/peer-disposed', 'gateway/service-unavailable', 'gateway/context-unavailable']);
const RETRYABLE_BUSY = new Set(['session/agent-busy', 'session/writer-held']);

function fieldOf(failure: unknown, key: 'code' | 'message'): string | undefined {
  if (typeof failure !== 'object' || failure === null) return undefined;
  const value = (failure as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function toHostAdapterError(failure: unknown): HostAdapterError {
  const code = fieldOf(failure, 'code');
  const message = fieldOf(failure, 'message');
  const cause = failure;

  if (code !== undefined && PERMISSION_DENIED.has(code)) {
    return new HostAdapterError('permission_denied', message ?? 'DeepSeek Harness denied the request.', { cause });
  }
  if (code !== undefined && NOT_CONNECTED.has(code)) {
    return new HostAdapterError('not_connected', message ?? 'DeepSeek Harness is not connected.', { cause });
  }
  if (code !== undefined && RETRYABLE_BUSY.has(code)) {
    return new HostAdapterError('host_error', `${code}: ${message ?? 'the session is busy'}`, {
      cause,
      retryable: true,
    });
  }
  const label = code ?? 'unknown';
  const detail = message ?? 'the request failed';
  return new HostAdapterError('host_error', `${label}: ${detail}`, { cause });
}
