// ============================================================
// Transporte HTTP (Streamable HTTP, sem sessão)
// ============================================================
// Pensado para ficar atrás de um gateway MCP (rede interna).
// - Sem estado: cada POST cria um servidor MCP e um transporte novos.
// - Exige token Bearer, a menos que se libere de forma explícita.
// - GET /health responde sem token (verificação de saúde).
// ============================================================

import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

export interface HttpOptions {
  port: number;
  host: string;
  path: string;
  /** Token Bearer esperado. Obrigatório, salvo `allowUnauthenticated`. */
  token?: string;
  allowUnauthenticated?: boolean;
  /** Limite do corpo da requisição, em bytes (padrão 1 MiB). */
  maxBodyBytes?: number;
}

function tokenConfere(recebido: string | undefined, esperado: string): boolean {
  if (!recebido) return false;
  const m = /^Bearer\s+(.+)$/i.exec(recebido);
  if (!m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

function responder(res: ServerResponse, status: number, corpo: unknown, extra: Record<string, string> = {}): void {
  const texto = typeof corpo === "string" ? corpo : JSON.stringify(corpo);
  res.writeHead(status, {
    "content-type": typeof corpo === "string" ? "text/plain; charset=utf-8" : "application/json",
    ...extra,
  });
  res.end(texto);
}

function erroJsonRpc(res: ServerResponse, status: number, code: number, message: string, extra: Record<string, string> = {}): void {
  responder(res, status, { jsonrpc: "2.0", error: { code, message }, id: null }, extra);
}

class CorpoGrande extends Error {}

function lerCorpo(req: IncomingMessage, limite: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = [];
    let total = 0;
    req.on("data", (c: Buffer) => {
      total += c.length;
      if (total > limite) {
        reject(new CorpoGrande("corpo grande demais"));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
    req.on("error", reject);
  });
}

export function startHttpServer(build: () => McpServer, opts: HttpOptions): Promise<Server> {
  if (!opts.token && !opts.allowUnauthenticated) {
    return Promise.reject(
      new Error(
        "O transporte HTTP exige MCP_HTTP_TOKEN (ou MCP_HTTP_ALLOW_UNAUTHENTICATED=true de forma explícita)."
      )
    );
  }
  const limite = opts.maxBodyBytes ?? 1024 * 1024;

  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && url.pathname === "/health") {
        responder(res, 200, "ok");
        return;
      }
      if (url.pathname !== opts.path) {
        responder(res, 404, "não encontrado");
        return;
      }
      if (opts.token && !tokenConfere(req.headers.authorization, opts.token)) {
        erroJsonRpc(res, 401, -32001, "não autorizado", { "www-authenticate": "Bearer" });
        return;
      }
      if (req.method !== "POST") {
        erroJsonRpc(res, 405, -32000, "método não permitido (modo sem sessão: use POST)", { allow: "POST" });
        return;
      }

      let corpo: unknown;
      try {
        corpo = JSON.parse(await lerCorpo(req, limite));
      } catch (err) {
        if (err instanceof CorpoGrande) {
          erroJsonRpc(res, 413, -32600, "corpo grande demais");
        } else {
          erroJsonRpc(res, 400, -32700, "JSON inválido");
        }
        return;
      }

      const server = build();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, corpo);
    } catch (err) {
      console.error("Erro no transporte HTTP:", err instanceof Error ? err.message : err);
      if (!res.headersSent) erroJsonRpc(res, 500, -32603, "erro interno");
    }
  });

  return new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(opts.port, opts.host, () => resolve(http));
  });
}
