/**
 * Generates an RFC 9562 time-sortable UUIDv7 string (lowercase hex with hyphens)
 * using universal Web Crypto (`globalThis.crypto.getRandomValues`), compatible with
 * Node.js, Electron Main/Renderer, and Cloudflare Workers.
 */
export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  // 48-bit big-endian Unix timestamp in milliseconds
  const msBig = BigInt(nowMs);
  bytes[0] = Number((msBig >> 40n) & 0xffn);
  bytes[1] = Number((msBig >> 32n) & 0xffn);
  bytes[2] = Number((msBig >> 24n) & 0xffn);
  bytes[3] = Number((msBig >> 16n) & 0xffn);
  bytes[4] = Number((msBig >> 8n) & 0xffn);
  bytes[5] = Number(msBig & 0xffn);

  // Version 7 (0111)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // Variant RFC 4122 (10xx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

let lastHlcWall = 0;
let lastHlcCounter = 0;

/**
 * Generates a monotonic Hybrid Logical Clock string: "<wall_ms_padded>:<counter_4>:<device_id>".
 * Lexicographically sortable in SQLite and Cloudflare D1.
 */
export function nextHlcTimestamp(deviceId: string, nowMs: number = Date.now()): string {
  if (nowMs > lastHlcWall) {
    lastHlcWall = nowMs;
    lastHlcCounter = 0;
  } else {
    lastHlcCounter += 1;
  }
  const wallPart = String(lastHlcWall).padStart(15, '0');
  const counterPart = String(lastHlcCounter).padStart(4, '0');
  return `${wallPart}:${counterPart}:${deviceId}`;
}
