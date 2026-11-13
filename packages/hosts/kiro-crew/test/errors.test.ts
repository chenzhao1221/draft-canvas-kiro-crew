import { describe, expect, it } from 'vitest';
import { HostAdapterError } from '@draft-canvas/core';
import { CrewHttpError, httpStatusOf, retryAfterMsOf, toHostAdapterError, unwrapApiResult } from '../src/errors';
import { errorWith, loadFixture } from './support/bindings';

interface ErrorCase {
  name: string;
  expect: string;
  retryAfterMs?: number;
  error: { message: string; [key: string]: unknown };
}

const fixture = loadFixture<{ cases: ErrorCase[] }>('errors');

function build(entry: ErrorCase): Error {
  const { message, ...extra } = entry.error;
  return errorWith(message, extra);
}

/**
 * Error mapping (ADAPTER_INTERFACE section 15, design 7.3). The status may arrive on the error, on
 * `response.status`, or only in the message text, so every spelling in the fixture is covered.
 */
describe('toHostAdapterError', () => {
  for (const entry of fixture.cases) {
    it(`maps ${entry.name} to ${entry.expect}`, () => {
      const mapped = toHostAdapterError(build(entry));
      expect(mapped.code).toBe(entry.expect);
      if (entry.expect === 'rate_limited') {
        expect(mapped.options.retryable).toBe(true);
        expect(mapped.options.retryAfterMs).toBe(entry.retryAfterMs);
      }
    });
  }

  it('reads Retry-After from a Headers-like object', () => {
    const error = errorWith('Slow down', {
      status: 429,
      headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '4' : null) },
    });
    const mapped = toHostAdapterError(error);
    expect(mapped.code).toBe('rate_limited');
    expect(mapped.options.retryAfterMs).toBe(4000);
  });

  it('keeps the original error as the cause and the message', () => {
    const original = errorWith('Forbidden', { status: 403 });
    const mapped = toHostAdapterError(original);
    expect(mapped.message).toBe('Forbidden');
    expect(mapped.options.cause).toBe(original);
  });

  it('maps the SDK refusal of an unapproved path to permission_denied', () => {
    const sdkError = new Error('[app-sdk] App "draft-canvas" not permitted to access /api/chat/slots. Declared: []');
    sdkError.name = 'AppApiPermissionError';
    expect(toHostAdapterError(sdkError).code).toBe('permission_denied');
  });

  it('passes an existing HostAdapterError through unchanged', () => {
    const original = new HostAdapterError('payload_too_large', 'Too big');
    expect(toHostAdapterError(original)).toBe(original);
  });

  it('maps a thrown string to host_error with that text', () => {
    const mapped = toHostAdapterError('the socket closed');
    expect(mapped.code).toBe('host_error');
    expect(mapped.message).toBe('the socket closed');
  });
});

describe('status and header helpers', () => {
  it('ignores a status outside the HTTP range', () => {
    expect(httpStatusOf(errorWith('weird', { status: 7 }))).toBeUndefined();
    expect(httpStatusOf('HTTP 418')).toBe(418);
  });

  it('returns undefined when there is no usable Retry-After', () => {
    expect(retryAfterMsOf(errorWith('no header', { status: 429 }))).toBeUndefined();
    expect(retryAfterMsOf(errorWith('zero', { status: 429, retryAfter: 'soon' }))).toBeUndefined();
  });
});

describe('unwrapApiResult', () => {
  it('throws CrewHttpError for a response that is not ok', async () => {
    const response = { ok: false, status: 404, json: async () => ({}) };
    await expect(unwrapApiResult(response)).rejects.toBeInstanceOf(CrewHttpError);
    await expect(unwrapApiResult(response)).rejects.toMatchObject({ status: 404 });
  });

  it('parses the JSON body of an ok response', async () => {
    const response = { ok: true, status: 200, json: async () => ({ messages: [] }) };
    await expect(unwrapApiResult(response)).resolves.toEqual({ messages: [] });
  });

  it('passes parsed JSON through', async () => {
    const body = { slots: ['slot-a'] };
    await expect(unwrapApiResult(body)).resolves.toBe(body);
  });

  it('turns a CrewHttpError into the documented adapter code', async () => {
    const mapped = toHostAdapterError(new CrewHttpError(403, { ok: false, status: 403 }));
    expect(mapped.code).toBe('permission_denied');
  });
});
