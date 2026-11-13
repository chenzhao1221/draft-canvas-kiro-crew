/**
 * The `permissions.api` matcher of the Kiro Crew 0.12.2 app-sdk, copied as plain code (no SDK dependency).
 *
 * Source: read from the host bundle (read-only); the logic is reproduced here as observed. Facts that
 * follow from it and that the manifest must respect:
 *
 * - The checked value is the pathname only (`new URL(url, "http://localhost").pathname`): no query
 *   string, no HTTP method.
 * - Each declared entry is compared as written. A `"GET /api/chat/slots"` entry can never equal a
 *   pathname, and `{slot}` is not a parameter.
 * - An entry without a trailing `*` matches the path itself and everything below it
 *   (`path === n || path.startsWith(n + "/")`). `"/api/chat"` therefore also allows `/api/chat/slots`.
 * - The matcher cannot restrict by HTTP method.
 */
export function isAllowed(allowed: readonly string[], path: string): boolean {
  return allowed.some((raw) => {
    const n = raw.trim();
    if (!n) return false;
    if (n.endsWith('/*')) {
      const e = n.slice(0, -2);
      return path === e || path.startsWith(e + '/');
    }
    return n.endsWith('*') ? path.startsWith(n.slice(0, -1)) : path === n || path.startsWith(n + '/');
  });
}

/** What the SDK checks for a request URL: the pathname, without query string or fragment. */
export function checkedPath(url: string): string {
  return new URL(url, 'http://localhost').pathname;
}
