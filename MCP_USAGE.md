# MCP Usage — Pheromone-Net

Pheromone-Net exposes a local stdio MCP server with two tools:
- `check_endpoint`: inspect current friction score (`clear` | `caution` | `avoid`), known cause, and workaround before spending tokens on a broken endpoint.
- `report_failure`: submit a failure snippet (`pending` until verified by the scout swarm) to unlock 7 days of free Give-to-Get preflight access.

## Client Configuration Example

Add this entry to your MCP client config (Claude Desktop, Cursor, Antigravity, etc.):

```json
{
  "mcpServers": {
    "pheromone-net": {
      "command": "npm",
      "args": ["run", "mcp", "--silent"],
      "cwd": "/srv/pheromone-net",
      "env": {
        "DB_PATH": "/srv/pheromone-net/data/pheromone.db"
      }
    }
  }
}
```
