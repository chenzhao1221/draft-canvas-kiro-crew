import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROUTE_CHAT, ROUTE_SLOTS, slotRoute } from '../src/adapter';
import { checkedPath, isAllowed } from './support/sdk-permissions';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOST_ROOT = resolve(HERE, '..');
const MANIFEST_PATH = resolve(HOST_ROOT, 'app.json');

function declaredApi(path: string): string[] {
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { permissions?: { api?: unknown } };
  const api = manifest.permissions?.api;
  if (!Array.isArray(api) || !api.every((entry) => typeof entry === 'string')) {
    throw new Error(`${path}: permissions.api must be an array of strings`);
  }
  return api as string[];
}

describe('SDK permissions matcher (Crew 0.12.2, copied)', () => {
  it('compares the pathname as written, so an "METHOD /path" entry never matches', () => {
    expect(isAllowed(['GET /api/chat/slots'], '/api/chat/slots')).toBe(false);
    expect(isAllowed(['POST /api/chat'], '/api/chat')).toBe(false);
  });

  it('does not treat {slot} as a parameter', () => {
    expect(isAllowed(['/api/chat/slots/{slot}'], '/api/chat/slots/abc')).toBe(false);
    expect(isAllowed(['/api/chat/slots/{slot}'], '/api/chat/slots/{slot}')).toBe(true);
  });

  it('allows the entry itself and everything below it', () => {
    expect(isAllowed(['/api/chat/slots'], '/api/chat/slots')).toBe(true);
    expect(isAllowed(['/api/chat/slots'], '/api/chat/slots/abc')).toBe(true);
    expect(isAllowed(['/api/chat/slots'], '/api/chat/slots2')).toBe(false);
    expect(isAllowed(['/api/*'], '/api')).toBe(true);
    expect(isAllowed(['/api/chat*'], '/api/chatter')).toBe(true);
  });

  it('ignores empty entries and checks the pathname only', () => {
    expect(isAllowed(['', '   '], '/api/chat')).toBe(false);
    expect(checkedPath('/api/chat/slots?limit=5#x')).toBe('/api/chat/slots');
    expect(checkedPath('http://localhost:5476/api/chat')).toBe('/api/chat');
  });
});

describe('app.json permissions.api', () => {
  const manifestApi = declaredApi(MANIFEST_PATH);

  it('declares bare paths, not "METHOD /path" strings', () => {
    for (const entry of manifestApi) {
      expect(entry, `entry ${JSON.stringify(entry)}`).toMatch(/^\/[^\s{}*]*$/);
    }
  });

  it('allows the three routes the adapter calls', () => {
    expect(isAllowed(manifestApi, ROUTE_SLOTS)).toBe(true);
    expect(isAllowed(manifestApi, slotRoute('slot-a'))).toBe(true);
    expect(isAllowed(manifestApi, slotRoute('a slot/with:odd chars'))).toBe(true);
    expect(isAllowed(manifestApi, ROUTE_CHAT)).toBe(true);
    expect(ROUTE_SLOTS).toBe('/api/chat/slots');
    expect(ROUTE_CHAT).toBe('/api/chat');
  });

  it('allows the adapter routes after the SDK strips the query string', () => {
    expect(isAllowed(manifestApi, checkedPath(`${slotRoute('slot-a')}?limit=50`))).toBe(true);
  });

  it('rejects unrelated Gateway paths', () => {
    for (const path of ['/api/apps', '/api/apps/draft-canvas/uninstall', '/api/apps/install', '/api', '/api/chatter', '/api/settings', '/']) {
      expect(isAllowed(manifestApi, path), path).toBe(false);
    }
  });

  it('does not grant wildcards', () => {
    expect(manifestApi.some((entry) => entry.includes('*'))).toBe(false);
  });

});

describe('app.json version', () => {
  it('is 0.1.15 (Crew recognizes an update by this field)', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { version?: string };
    expect(manifest.version).toBe('0.1.15');
  });

  it('asks for chat events of user-opened chats only (slots:user, not slots:all)', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { permissions?: { events?: string[] } };
    expect(manifest.permissions?.events).toEqual(['slots:user']);
  });

  it('uses a versioned panel entry so an update cannot keep serving a cached panel.js', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as {
      version?: string;
      contributes?: { panelTabs?: Array<{ entry?: string }> };
    };
    expect(manifest.contributes?.panelTabs?.[0]?.entry).toBe('panel-' + manifest.version + '.js');
  });
});
