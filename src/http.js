// Small HTTP helper with timeout and a descriptive User-Agent (some public APIs reject default agents).
import { APP_ID, VERSION } from "./config.js";

export class HttpError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

export async function httpJson(url, { method = "GET", body, headers = {}, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: { accept: "application/json", "user-agent": `${APP_ID}/${VERSION}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
    if (!res.ok) throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}: ${JSON.stringify(json).slice(0, 300)}`, res.status, json);
    return { status: res.status, json };
  } finally {
    clearTimeout(t);
  }
}
