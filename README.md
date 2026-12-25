# muart-mcp

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![MCP Remote](https://img.shields.io/badge/MCP-https%3A%2F%2Fmuart.ai%2Fmcp-black.svg)](https://muart.ai/guides/mcp-ai-media-server)

Official zero-dependency **Model Context Protocol (MCP)** server and `stdio` bridge for **[Muart API](https://muart.ai)** — generate images, videos, speech, and music across **25+ curated models** (including **Kling 4.5**, **Seedance 2.6**, **Nano Banana 3**, **GPT Image 2.6**, **Seedream 5.5**, **Wan 3.0**, **FLUX 2 Pro**, **ElevenLabs V4**, and **Suno V6**) using a single API key.

- **Zero runtime dependencies** (Node.js `>= 18` native `fetch`).
- **Dual transport**: connect directly over Streamable HTTP (`https://muart.ai/mcp`) **or** run locally via `npx -y github:ZheLogic/muart-mcp` for stdio-only MCP clients (Claude Desktop, Cursor, Windsurf, Cline, VS Code).
- **Upfront millicredit pricing & `$0` on failed runs**: every failed upstream generation automatically refunds reserved credits.
- **No subscriptions**: one-time credit packs starting at **$10** that never expire (`100 credits = $1`, with 2%–5% volume bonuses).

---

## Quick Start

### Option 1: One-Command `npx` (Stdio — Claude Desktop, Cursor, Windsurf, Cline)

Create a scoped API key at [muart.ai/keys](https://muart.ai/keys) and add this to your MCP configuration. `npx` runs the bridge straight from this repository, so you need Node.js 18+ and git; it is not published on npm:

```json
{
  "mcpServers": {
    "muart": {
      "command": "npx",
      "args": ["-y", "github:ZheLogic/muart-mcp"],
      "env": {
        "MUART_API_KEY": "mu_your_api_key_here"
      }
    }
  }
}
```

### Option 2: Direct Remote Streamable HTTP (Zero Local Process)

**Claude Code CLI:**

```bash
claude mcp add --transport http muart https://muart.ai/mcp \
  --header "Authorization: Bearer $MUART_API_KEY"
```

**Cursor / Windsurf (`mcp.json`):**

```json
{
  "mcpServers": {
    "muart": {
      "url": "https://muart.ai/mcp",
      "headers": {
        "Authorization": "Bearer ${env:MUART_API_KEY}"
      }
    }
  }
}
```

### Verify Connectivity at `$0` Cost

```bash
npx -y github:ZheLogic/muart-mcp --check
```

Runs `initialize` + `tools/list` (and `credits_get` if `MUART_API_KEY` is set) without creating any generation tasks.

---

## Exposed MCP Tools (5)

| Tool | Cost | Description |
| :--- | :---: | :--- |
| `models_list` | `$0` | List available Muart creative models across `image`, `video`, and `audio`, including supported modes, accepted parameters, and required inputs. |
| `prices_get` | `$0` | Inspect live millicredit pricing (`1,000 millicredits = 1 credit`) and `price_version` before submitting a job. |
| `credits_get` | `$0` | Check account credit balance and reserved units for setup verification or budget checks. |
| `generation_create` | Metered | Submit an asynchronous media generation task (`POST /v1/generations`) with an `idempotency_key`. Automatically refunds `$0` if the task fails. |
| `task_get` | `$0` | Poll task status (`queued` → `processing` → `succeeded` / `failed`) and obtain private asset download URLs. |

---

## Highlighted Models (25 Published)

- **Video (11)**: `kling-4-5` (up to 45s 1080p + sound), `seedance-2-6` (up to 30s 4K + 30 image/10 audio refs), `gemini-omni-1-2-flash`, `happywan`, `wan-3-0`, `kling-4-0`, `kling-3`, `seedance-2-5`, `seedance-2`, `seedance-2-fast`, `hailuo-2-3-pro`
- **Image (12)**: `gpt-image-2-6`, `nano-banana-3`, `seedream-5-5`, `flux-2-pro`, `flux-kontext-pro`, `gpt-image-2`, `gpt-images-2-5-sunburst`, `grok-imagine-image-2`, `nano-banana-pro`, `nano-banana-2`, `seedream-5-pro`, `qwen-image-3`
- **Audio (2)**: `elevenlabs-v4` (speech), `suno-v6` (music)

Full model catalog and pricing: [muart.ai/models](https://muart.ai/models) · [muart.ai/api-pricing](https://muart.ai/api-pricing)

---

## CLI Options & Environment Variables

| Option / Env | Default | Purpose |
| :--- | :--- | :--- |
| `MUART_API_KEY` | *(empty)* | Scoped Bearer API key from `https://muart.ai/keys`. Optional for `initialize`/`tools/list`; required for authenticated tool calls. |
| `MUART_MCP_URL` / `--url` | `https://muart.ai/mcp` | Remote Streamable HTTP endpoint (HTTPS or localhost only). |
| `MUART_MCP_TIMEOUT_MS` / `--timeout` | `60000` | Per-request HTTP timeout in milliseconds. |
| `--check` | — | Run a `$0` health check and print JSON summary. |
| `--print-config` | — | Print copy-paste configs for Claude Desktop, Cursor, and Claude Code. |

---

## Security

- Never hardcode or commit `MUART_API_KEY`; pass it via environment variables or your host secret store.
- `muart-mcp` never logs API keys and refuses plain `http://` endpoints except loopback (`localhost` / `127.0.0.1`).
- Generated outputs are private R2 assets downloaded with `Authorization: Bearer $MUART_API_KEY`.

## Links

- Website & Console: [muart.ai](https://muart.ai)
- MCP Guide: [muart.ai/guides/mcp-ai-media-server](https://muart.ai/guides/mcp-ai-media-server)
- Agent Skills Repo: [github.com/ZheLogic/muart-skills](https://github.com/ZheLogic/muart-skills)
- Live Agent Skill File: [muart.ai/SKILL.md](https://muart.ai/SKILL.md)
- Support: `support@muart.ai`
