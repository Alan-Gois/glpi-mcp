import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { startHttpServer } from "../http-server.js";

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "teste", version: "1" },
  },
};

function build(): McpServer {
  return new McpServer({ name: "teste", version: "0.0.1" });
}

async function subir(token?: string): Promise<{ server: Server; base: string }> {
  const server = await startHttpServer(build, {
    port: 0,
    host: "127.0.0.1",
    path: "/mcp",
    token,
  });
  const { port } = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${port}` };
}

const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  ...extra,
});

describe("transporte HTTP", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    ({ server, base } = await subir("segredo-de-teste"));
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("responde /health sem token", async () => {
    const r = await fetch(`${base}/health`);
    expect(r.status).toBe(200);
  });

  it("recusa chamada sem token", async () => {
    const r = await fetch(`${base}/mcp`, { method: "POST", headers: headers(), body: JSON.stringify(INIT) });
    expect(r.status).toBe(401);
  });

  it("recusa token errado", async () => {
    const r = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: headers({ authorization: "Bearer errado" }),
      body: JSON.stringify(INIT),
    });
    expect(r.status).toBe(401);
  });

  it("aceita initialize com o token certo", async () => {
    const r = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: headers({ authorization: "Bearer segredo-de-teste" }),
      body: JSON.stringify(INIT),
    });
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).toContain("protocolVersion");
  });

  it("recusa GET no caminho do MCP (sem sessão)", async () => {
    const r = await fetch(`${base}/mcp`, { headers: headers({ authorization: "Bearer segredo-de-teste" }) });
    expect(r.status).toBe(405);
  });

  it("devolve 404 em outro caminho", async () => {
    const r = await fetch(`${base}/outro`, { headers: headers({ authorization: "Bearer segredo-de-teste" }) });
    expect(r.status).toBe(404);
  });

  it("recusa corpo que não é JSON", async () => {
    const r = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: headers({ authorization: "Bearer segredo-de-teste" }),
      body: "isto nao e json",
    });
    expect(r.status).toBe(400);
  });
});

describe("transporte HTTP sem token configurado", () => {
  it("não sobe sem token a menos que seja liberado de forma explícita", async () => {
    await expect(
      startHttpServer(build, { port: 0, host: "127.0.0.1", path: "/mcp" })
    ).rejects.toThrow(/token/i);
  });

  it("sobe sem token quando liberado de forma explícita", async () => {
    const server = await startHttpServer(build, {
      port: 0,
      host: "127.0.0.1",
      path: "/mcp",
      allowUnauthenticated: true,
    });
    await new Promise<void>((r) => server.close(() => r()));
  });
});
