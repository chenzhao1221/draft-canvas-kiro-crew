import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CrewBindings } from '../../src/bindings';

/** Fixtures are synthetic Gateway/WebSocket payloads compiled from the docs (see fixtures/*.json). */
export function loadFixture<T>(name: 'frames' | 'history' | 'errors'): T {
  // vitest runs each package with its own directory as cwd (see vitest.config.ts include).
  return JSON.parse(readFileSync(resolve(process.cwd(), 'test', 'fixtures', `${name}.json`), 'utf8')) as T;
}

/** Lets queued microtasks and the adapter's frame chain run. */
export async function settle(times = 40): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

export interface ApiCall {
  method: 'get' | 'post';
  path: string;
  body?: unknown;
}

export interface OpenChatCall {
  slotKey: string;
  message: string;
  autoSend: boolean;
}

/**
 * `useAppApi()` stand-in. Routes are keyed by path; a route can hold a value or a function, and a route
 * can be made to fail with a given error object.
 */
export class FakeApi {
  readonly calls: ApiCall[] = [];
  private readonly routes = new Map<string, unknown>();
  private readonly failures = new Map<string, unknown>();

  on(path: string, value: unknown): this {
    this.routes.set(path, value);
    return this;
  }

  failWith(path: string, error: unknown): this {
    this.failures.set(path, error);
    return this;
  }

  async get(path: string): Promise<unknown> {
    this.calls.push({ method: 'get', path });
    const failure = this.failures.get(path);
    if (failure !== undefined) throw failure;
    return this.routes.get(path);
  }

  async post(path: string, body: unknown): Promise<unknown> {
    this.calls.push({ method: 'post', path, body });
    const failure = this.failures.get(path);
    if (failure !== undefined) throw failure;
    return this.routes.get(path);
  }
}

export class FakeBindings implements CrewBindings {
  readonly api = new FakeApi();
  readonly chats: OpenChatCall[] = [];
  slotKey: string | null;
  hostVersion: string | undefined;
  openChatError: unknown = undefined;

  constructor(options: { slotKey?: string | null; hostVersion?: string } = {}) {
    this.slotKey = options.slotKey ?? null;
    this.hostVersion = options.hostVersion;
  }

  readonly openChat = async (options: OpenChatCall): Promise<void> => {
    this.chats.push(options);
    if (this.openChatError !== undefined) throw this.openChatError;
  };
}

/** An `Error` with extra properties, as the SDK might surface an HTTP failure. */
export function errorWith(message: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), extra);
}
