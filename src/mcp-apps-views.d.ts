/* Root site typecheck follows the canonical MCP Apps view generator in
   console/agent-env-mcp-server. Its SDK import is type-only and the package is
   installed only under console/, so declare the one type it asks for. */
declare module '@modelcontextprotocol/server' {
  export type McpServer = unknown
}
