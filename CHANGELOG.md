# Changelog

## 1.0.0 — 2026-12-20

- Initial release of `muart-mcp`: zero-dependency stdio <-> Streamable HTTP MCP bridge for `https://muart.ai/mcp`.
- Supports anonymous `initialize`, `ping`, and `tools/list` discovery plus authenticated tool execution (`models_list`, `prices_get`, `credits_get`, `generation_create`, `task_get`).
- Added `--check` zero-cost health check and `--print-config` client configuration generator.
- Bundled `server.json` (Official MCP Registry), `smithery.yaml`, `glama.json`, and `Dockerfile`.
