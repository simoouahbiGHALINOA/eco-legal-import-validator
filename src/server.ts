import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { IMPORT_LIMITS, validateLegalImport } from "./validator.js";

class PayloadTooLargeError extends Error {}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += data.byteLength;
    if (size > IMPORT_LIMITS.bodyBytes) throw new PayloadTooLargeError("Request body exceeds the 1 MB limit.");
    chunks.push(data);
  }
  if (size === 0) throw new SyntaxError("Request body must contain JSON.");
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

export function createValidatorServer() {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/health") {
      send(response, 200, { status: "ok", service: "eco-legal-import-validator" });
      return;
    }
    if (url.pathname !== "/imports/validate") {
      send(response, 404, { error: "not_found", message: "Route not found." });
      return;
    }
    if (request.method !== "POST") {
      send(response, 405, { error: "method_not_allowed", message: "Use POST for import validation." });
      return;
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
      send(response, 415, { error: "unsupported_media_type", message: "Content-Type must be application/json." });
      return;
    }
    try {
      const result = validateLegalImport(await readJson(request));
      send(response, result.valid ? 200 : 422, result);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        send(response, 413, { error: "payload_too_large", message: error.message });
        return;
      }
      if (error instanceof SyntaxError) {
        send(response, 400, { error: "invalid_json", message: "Request body must be valid JSON." });
        return;
      }
      send(response, 500, { error: "internal_error", message: "Unable to validate import." });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4173);
  createValidatorServer().listen(port, process.env.HOST ?? "127.0.0.1", () => {
    console.log(`eco-legal-import-validator listening on port ${port}`);
  });
}
