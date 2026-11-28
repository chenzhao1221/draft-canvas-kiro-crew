import { describe, expect, it } from 'vitest';
import { HostAdapterError } from '@draft-canvas/core';
import { toHostAdapterError } from '../src/errors';

describe('toHostAdapterError', () => {
  it('maps remote-access/denied to permission_denied', () => {
    const failure = { code: 'remote-access/denied', message: 'no grant' };
    const err = toHostAdapterError(failure);
    expect(err).toBeInstanceOf(HostAdapterError);
    expect(err.code).toBe('permission_denied');
    expect(err.message).toBe('no grant');
    expect(err.options.cause).toBe(failure);
  });

  it('maps the three gateway codes to not_connected', () => {
    for (const code of ['gateway/peer-disposed', 'gateway/service-unavailable', 'gateway/context-unavailable']) {
      expect(toHostAdapterError({ code, message: 'gone' }).code).toBe('not_connected');
    }
  });

  it('maps agent-busy and writer-held to a retryable host_error that names the code', () => {
    for (const code of ['session/agent-busy', 'session/writer-held']) {
      const err = toHostAdapterError({ code, message: 'try later' });
      expect(err.code).toBe('host_error');
      expect(err.options.retryable).toBe(true);
      expect(err.message).toContain(code);
    }
  });

  it('maps any other code to host_error with the code in the message and the failure as cause', () => {
    const failure = { code: 'session/unknown-thing', message: 'boom' };
    const err = toHostAdapterError(failure);
    expect(err.code).toBe('host_error');
    expect(err.message).toContain('session/unknown-thing');
    expect(err.message).toContain('boom');
    expect(err.options.cause).toBe(failure);
    expect(err.options.retryable).toBeUndefined();
  });

  it('still reports the code when the failure has no message', () => {
    const err = toHostAdapterError({ code: 'session/unknown-thing' });
    expect(err.code).toBe('host_error');
    expect(err.message).toContain('session/unknown-thing');
  });

  it('gives a usable host_error for a failure without a code or message', () => {
    for (const failure of [{}, null, undefined, 'text', 42, { code: '', message: '' }]) {
      const err = toHostAdapterError(failure);
      expect(err).toBeInstanceOf(HostAdapterError);
      expect(err.code).toBe('host_error');
      expect(err.message).toContain('unknown');
    }
  });

  it('classifies by code only, not by words in the message', () => {
    const err = toHostAdapterError({ code: 'session/unknown-thing', message: 'remote-access/denied' });
    expect(err.code).toBe('host_error');
  });
});
