import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

import {
  DEFAULT_MCP_URL,
  forwardJsonRpc,
  handleStdioLine,
  resolveConfig,
  runHealthCheck,
} from '../src/bridge.mjs';

const BIN_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../bin/muart-mcp.mjs'
);

const MOCK_TOOLS = [
  { name: 'models_list', description: 'List models', inputSchema: { type: 'object', properties: {} } },
  { name: 'prices_get', description: 'Get prices', inputSchema: { type: 'object', properties: {} } },
  { name: 'credits_get', description: 'Get credits', inputSchema: { type: 'object', properties: {} } },
  { name: 'generation_create', description: 'Create generation', inputSchema: { type: 'object', properties: {} } },
  { name: 'task_get', description: 'Poll task', inputSchema: { type: 'object', properties: {} } },
];

function startMockMcpServer() {
  const seenAuth = [];
  const server = http.createServer((req, res) => {
    if (req.url !== '/mcp' || req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return;
    }
    seenAuth.push(req.headers.authorization || null);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const handleOne = (msg) => {
        if (msg.id === undefined) return null;
        if (msg.method === 'initialize') {
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'muart-api', version: '1.0.0' },
            },
          };
        }
        if (msg.method === 'ping') {
          return { jsonrpc: '2.0', id: msg.id, result: {} };
        }
        if (msg.method === 'tools/list') {
          return { jsonrpc: '2.0', id: msg.id, result: { tools: MOCK_TOOLS } };
        }
        if (msg.method === 'tools/call') {
          if (req.headers.authorization !== 'Bearer mu_test_dummy_token_0000') {
            return {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      status: 401,
                      error: { code: 'api_key_required', message: 'Send an API key as a Bearer token.' },
                    }),
                  },
                ],
              },
            };
          }
          if (msg.params?.name === 'credits_get') {
            return {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      balance: 10000,
                      reserved: 0,
                      unit: 'millicredit',
                      credits: 10,
                      reserved_credits: 0,
                    }),
                  },
                ],
              },
            };
          }
          if (msg.params?.name === 'models_list') {
            return {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({ total_matching: 25, returned: 2, data: [{ id: 'kling-4-5' }, { id: 'seedance-2-6' }] }),
                  },
                ],
              },
            };
          }
        }
        return {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` },
        };
      };

      if (Array.isArray(parsed)) {
        const out = parsed.map(handleOne).filter(Boolean);
        if (!out.length) {
          res.writeHead(202);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
        return;
      }

      const out = handleOne(parsed);
      if (!out) {
        res.writeHead(202);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/mcp`,
        seenAuth,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('resolveConfig validates URLs and enforces HTTPS outside loopback', () => {
  const def = resolveConfig({}, {});
  assert.equal(def.url, DEFAULT_MCP_URL);
  assert.equal(def.apiKey, '');

  const local = resolveConfig({ url: 'http://127.0.0.1:3028/mcp', apiKey: 'mu_abc' }, {});
  assert.equal(local.url, 'http://127.0.0.1:3028/mcp');
  assert.equal(local.apiKey, 'mu_abc');

  assert.throws(() => resolveConfig({ url: 'http://example.com/mcp' }, {}), /insecure HTTP/);
  assert.throws(() => resolveConfig({ url: 'ftp://muart.ai/mcp' }, {}), /Unsupported/);
});

test('handleStdioLine handles parse errors, notifications, and SSE frames', async () => {
  const config = resolveConfig({ url: 'http://127.0.0.1:9999/mcp' }, {});

  const badJson = await handleStdioLine('{broken', config, async () => {
    throw new Error('should not fetch');
  });
  const parsedErr = JSON.parse(badJson);
  assert.equal(parsedErr.error.code, -32700);

  const blank = await handleStdioLine('   ', config, async () => {
    throw new Error('should not fetch');
  });
  assert.equal(blank, null);

  const sseRes = await forwardJsonRpc(
    { jsonrpc: '2.0', id: 9, method: 'ping' },
    config,
    async () =>
      new Response('event: message\ndata: {"jsonrpc":"2.0","id":9,"result":{}}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
  );
  assert.deepEqual(sseRes, { jsonrpc: '2.0', id: 9, result: {} });
});

test('runHealthCheck works anonymously and with API key against mock server', async () => {
  const mock = await startMockMcpServer();
  try {
    const anon = await runHealthCheck(resolveConfig({ url: mock.url }, {}));
    assert.equal(anon.ok, true);
    assert.equal(anon.authenticated, false);
    assert.equal(anon.tools.length, 5);
    assert.deepEqual(anon.tools, [
      'models_list',
      'prices_get',
      'credits_get',
      'generation_create',
      'task_get',
    ]);

    const authed = await runHealthCheck(
      resolveConfig({ url: mock.url, apiKey: 'mu_test_dummy_token_0000' }, {})
    );
    assert.equal(authed.ok, true);
    assert.equal(authed.authenticated, true);
    assert.equal(authed.credits.credits, 10);
  } finally {
    await mock.close();
  }
});

test('CLI stdio subprocess bridges initialize, notifications, tools/list, batch, and auth end-to-end', async () => {
  const mock = await startMockMcpServer();
  try {
    const child = spawn(process.execPath, [BIN_PATH, '--url', mock.url], {
      env: { ...process.env, MUART_API_KEY: 'mu_test_dummy_token_0000' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'models_list', arguments: {} } }),
      JSON.stringify([
        { jsonrpc: '2.0', id: 4, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/cancelled' },
      ]),
    ];

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));

    child.stdin.write(`${lines.join('\n')}\n`);
    child.stdin.end();

    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0, `stderr was: ${stderr}`);
    assert.equal(stderr, '');

    const responses = stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(responses.length, 4);

    const byId = new Map();
    for (const r of responses) {
      if (Array.isArray(r)) byId.set('batch', r);
      else byId.set(r.id, r);
    }

    assert.equal(byId.get(1).result.serverInfo.name, 'muart-api');
    assert.equal(byId.get(2).result.tools.length, 5);
    const modelsPayload = JSON.parse(byId.get(3).result.content[0].text);
    assert.equal(modelsPayload.total_matching, 25);
    assert.deepEqual(byId.get('batch'), [{ jsonrpc: '2.0', id: 4, result: {} }]);
    assert.ok(mock.seenAuth.every((h) => h === 'Bearer mu_test_dummy_token_0000'));
  } finally {
    await mock.close();
  }
});

test('CLI --check and --print-config exit 0 without leaking secrets', async () => {
  const mock = await startMockMcpServer();
  try {
    const runCli = (args, env = {}) =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [BIN_PATH, ...args], {
          env: { ...process.env, ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d.toString('utf8')));
        child.stderr.on('data', (d) => (err += d.toString('utf8')));
        child.on('close', (code) => resolve({ code, out, err }));
      });

    const checkRes = await runCli(['--check', '--url', mock.url], {
      MUART_API_KEY: 'mu_test_dummy_token_0000',
    });
    assert.equal(checkRes.code, 0, checkRes.err);
    assert.ok(!checkRes.out.includes('mu_test_dummy_token_0000'), 'must never echo API key');
    const summary = JSON.parse(checkRes.out);
    assert.equal(summary.ok, true);
    assert.equal(summary.authenticated, true);

    const cfgRes = await runCli(['--print-config']);
    assert.equal(cfgRes.code, 0);
    const cfg = JSON.parse(cfgRes.out);
    assert.equal(cfg.remoteStreamableHttp.mcpServers.muart.url, DEFAULT_MCP_URL);
  } finally {
    await mock.close();
  }
});
