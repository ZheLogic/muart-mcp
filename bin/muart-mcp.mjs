#!/usr/bin/env node
import {
  BRIDGE_VERSION,
  DEFAULT_MCP_URL,
  resolveConfig,
  runHealthCheck,
  startStdioBridge,
} from '../src/bridge.mjs';

function parseArgs(argv) {
  const opts = {
    help: false,
    version: false,
    check: false,
    printConfig: false,
    url: undefined,
    timeoutMs: undefined,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--print-config') {
      opts.printConfig = true;
    } else if (arg === '--url' && argv[i + 1]) {
      opts.url = argv[++i];
    } else if (arg.startsWith('--url=')) {
      opts.url = arg.slice('--url='.length);
    } else if (arg === '--timeout' && argv[i + 1]) {
      opts.timeoutMs = Number(argv[++i]);
    } else if (arg.startsWith('--timeout=')) {
      opts.timeoutMs = Number(arg.slice('--timeout='.length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function printHelp() {
  process.stdout.write(`muart-mcp v${BRIDGE_VERSION} — Official MCP stdio bridge for Muart API (${DEFAULT_MCP_URL})

Usage:
  muart-mcp [options]

Options:
  --url <url>        Override remote MCP endpoint (default: ${DEFAULT_MCP_URL})
  --timeout <ms>     Per-request timeout in ms (default: 60000)
  --check            Run zero-cost health check (initialize + tools/list + credits_get if key set)
  --print-config     Print ready-to-paste Claude Desktop / Cursor / Claude Code MCP config
  -v, --version      Print version
  -h, --help         Show this help

Environment Variables:
  MUART_API_KEY      Muart API key from https://muart.ai/keys (optional for discovery, required for tool calls)
  MUART_MCP_URL      Override remote MCP endpoint (default: ${DEFAULT_MCP_URL})

Docs: https://muart.ai/guides/mcp-ai-media-server
`);
}

function printClientConfigs(url) {
  const snippet = {
    claudeDesktopOrCursorStdio: {
      mcpServers: {
        muart: {
          command: 'npx',
          args: ['-y', 'github:ZheLogic/muart-mcp'],
          env: {
            MUART_API_KEY: 'mu_your_api_key_here',
          },
        },
      },
    },
    remoteStreamableHttp: {
      mcpServers: {
        muart: {
          url,
          headers: {
            Authorization: 'Bearer ${env:MUART_API_KEY}',
          },
        },
      },
    },
    claudeCodeCli: `claude mcp add --transport http muart ${url} --header "Authorization: Bearer $MUART_API_KEY"`,
  };
  process.stdout.write(`${JSON.stringify(snippet, null, 2)}\n`);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`[muart-mcp] ${err.message}\nRun "muart-mcp --help" for usage.\n`);
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.version) {
    process.stdout.write(`${BRIDGE_VERSION}\n`);
    return;
  }

  let config;
  try {
    config = resolveConfig({ url: opts.url, timeoutMs: opts.timeoutMs });
  } catch (err) {
    process.stderr.write(`[muart-mcp] ${err.message}\n`);
    process.exit(2);
  }

  if (opts.printConfig) {
    printClientConfigs(config.url);
    return;
  }

  if (opts.check) {
    const result = await runHealthCheck(config);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exit(result.ok ? 0 : 1);
  }

  const { closed } = startStdioBridge({ config });
  await closed;
}

main().catch((err) => {
  process.stderr.write(
    `[muart-mcp] fatal: ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exit(1);
});
