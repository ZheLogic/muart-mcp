/**
 * Stateless stdio <-> Streamable HTTP MCP bridge for Muart API (https://muart.ai/mcp).
 * Zero runtime dependencies; works on Node.js >= 18.
 */

export const DEFAULT_MCP_URL = 'https://muart.ai/mcp';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const BRIDGE_VERSION = '1.0.0';

/**
 * Resolve configuration from env and optional overrides without ever logging secrets.
 */
export function resolveConfig(overrides = {}, env = process.env) {
  const url = (overrides.url || env.MUART_MCP_URL || DEFAULT_MCP_URL).trim();
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid MUART_MCP_URL: "${url}"`);
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported MCP URL protocol: "${parsed.protocol}"`);
  }
  if (
    parsed.protocol === 'http:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  ) {
    throw new Error(
      `Refusing insecure HTTP MCP endpoint "${parsed.hostname}". Use HTTPS or loopback.`
    );
  }

  const apiKey = (overrides.apiKey ?? env.MUART_API_KEY ?? '').trim();
  const timeoutMs =
    Number.isFinite(Number(overrides.timeoutMs)) && Number(overrides.timeoutMs) > 0
      ? Number(overrides.timeoutMs)
      : Number(env.MUART_MCP_TIMEOUT_MS) > 0
        ? Number(env.MUART_MCP_TIMEOUT_MS)
        : DEFAULT_TIMEOUT_MS;

  return {
    url: parsed.toString(),
    apiKey,
    timeoutMs,
  };
}

/**
 * Format a JSON-RPC 2.0 error object safely (never includes API keys).
 */
export function jsonRpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return {
    jsonrpc: '2.0',
    id: id === undefined ? null : id,
    error: err,
  };
}

/**
 * Determine whether a JSON-RPC payload contains only notifications (no id).
 */
export function isNotificationOnly(payload) {
  if (Array.isArray(payload)) {
    return payload.length > 0 && payload.every((item) => item && typeof item === 'object' && item.id === undefined);
  }
  return Boolean(payload && typeof payload === 'object' && payload.id === undefined);
}

/**
 * Forward a parsed JSON-RPC 2.0 message (or batch) to the Muart Remote MCP endpoint.
 */
export async function forwardJsonRpc(payload, config, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch is unavailable. Node.js >= 18 is required.');
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'User-Agent': `muart-mcp/${BRIDGE_VERSION}`,
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  let response;
  try {
    response = await fetchImpl(config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR');
    const id = !Array.isArray(payload) && payload && typeof payload === 'object' ? payload.id : null;
    if (isNotificationOnly(payload)) return null;
    return jsonRpcError(
      id,
      -32000,
      isAbort
        ? `Upstream MCP request timed out after ${config.timeoutMs}ms.`
        : `Upstream MCP network error: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 202 || response.status === 204) {
    return null;
  }

  const text = await response.text();
  if (!text.trim()) {
    if (isNotificationOnly(payload)) return null;
    const id = !Array.isArray(payload) && payload && typeof payload === 'object' ? payload.id : null;
    return jsonRpcError(id, -32000, `Empty response from upstream MCP (HTTP ${response.status}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines[dataLines.length - 1];
    if (!last) return null;
    try {
      return JSON.parse(last);
    } catch {
      const id = !Array.isArray(payload) && payload && typeof payload === 'object' ? payload.id : null;
      return jsonRpcError(id, -32000, 'Malformed SSE JSON-RPC frame from upstream MCP.');
    }
  }

  try {
    return JSON.parse(text);
  } catch {
    if (isNotificationOnly(payload)) return null;
    const id = !Array.isArray(payload) && payload && typeof payload === 'object' ? payload.id : null;
    return jsonRpcError(
      id,
      -32000,
      `Upstream MCP returned non-JSON response (HTTP ${response.status}).`
    );
  }
}

/**
 * Process a single newline-delimited JSON-RPC line from stdin.
 * Returns a serialized JSON string to write to stdout, or null if no response should be sent.
 */
export async function handleStdioLine(line, config, fetchImpl = globalThis.fetch) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return JSON.stringify(jsonRpcError(null, -32700, 'Parse error: invalid JSON.'));
  }

  const result = await forwardJsonRpc(parsed, config, fetchImpl);
  if (result === null || result === undefined) return null;
  return JSON.stringify(result);
}

/**
 * Zero-cost connectivity health check against the configured Muart MCP endpoint.
 * Runs initialize + tools/list; if MUART_API_KEY is present, also runs credits_get ($0 cost).
 */
export async function runHealthCheck(config, fetchImpl = globalThis.fetch) {
  const initRes = await forwardJsonRpc(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'muart-mcp-check', version: BRIDGE_VERSION },
      },
    },
    config,
    fetchImpl
  );
  if (!initRes || initRes.error) {
    return { ok: false, stage: 'initialize', response: initRes };
  }

  const toolsRes = await forwardJsonRpc(
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    config,
    fetchImpl
  );
  if (!toolsRes || toolsRes.error || !Array.isArray(toolsRes.result?.tools)) {
    return { ok: false, stage: 'tools/list', response: toolsRes };
  }

  const summary = {
    ok: true,
    endpoint: config.url,
    protocolVersion: initRes.result?.protocolVersion,
    serverInfo: initRes.result?.serverInfo,
    tools: toolsRes.result.tools.map((t) => t.name),
    authenticated: false,
    credits: null,
  };

  if (config.apiKey) {
    const creditsRes = await forwardJsonRpc(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'credits_get', arguments: {} },
      },
      config,
      fetchImpl
    );
    const isErr = Boolean(creditsRes?.error || creditsRes?.result?.isError);
    summary.authenticated = !isErr;
    const text = creditsRes?.result?.content?.[0]?.text;
    if (!isErr && typeof text === 'string') {
      try {
        const parsed = JSON.parse(text);
        summary.credits = {
          credits: parsed.credits,
          reserved_credits: parsed.reserved_credits,
          unit: parsed.unit,
        };
      } catch {
        summary.credits = null;
      }
    }
  }

  return summary;
}

/**
 * Start the newline-delimited stdio bridge loop.
 */
export function startStdioBridge({
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr,
  config,
  fetchImpl = globalThis.fetch,
}) {
  let buffer = '';
  const pending = new Set();
  let ended = false;

  const maybeResolveClose = () => {
    if (ended && pending.size === 0) {
      closeResolve();
    }
  };

  let closeResolve = () => {};
  const closed = new Promise((resolve) => {
    closeResolve = resolve;
  });

  const dispatchLine = (line) => {
    const task = handleStdioLine(line, config, fetchImpl)
      .then((serialized) => {
        if (serialized !== null) {
          output.write(`${serialized}\n`);
        }
      })
      .catch((err) => {
        errorOutput.write(
          `[muart-mcp] internal error: ${err instanceof Error ? err.message : String(err)}\n`
        );
      })
      .finally(() => {
        pending.delete(task);
        maybeResolveClose();
      });
    pending.add(task);
  };

  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      dispatchLine(line);
      idx = buffer.indexOf('\n');
    }
  });

  input.on('end', () => {
    if (buffer.trim()) {
      dispatchLine(buffer);
      buffer = '';
    }
    ended = true;
    maybeResolveClose();
  });

  return { closed };
}
