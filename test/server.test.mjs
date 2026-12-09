import test from "node:test";
import assert from "node:assert/strict";
import { createValidatorServer } from "../dist/server.js";

const validImport = {
  matters: [{ id: "matter-1", title: "Contract dispute", client: "Northwind", status: "open", openedAt: "2026-01-02T03:04:05Z" }],
  documents: [{ id: "doc-1", matterId: "matter-1", title: "Signed agreement", category: "contract", filename: "agreement.pdf", mediaType: "application/pdf", receivedAt: "2026-01-03T03:04:05Z" }],
  events: [{ id: "event-1", matterId: "matter-1", eventType: "document.added", occurredAt: "2026-01-03T03:04:05Z", actor: "A. Lawyer", summary: "Agreement added" }],
};

async function withServer(run) {
  const server = createValidatorServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("validates a strict matter, document, and event batch over HTTP", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/imports/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validImport),
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.valid, true);
    assert.equal(result.records.documents[0].matterId, "matter-1");
    assert.deepEqual(result.diagnostics, []);
  });
});

test("rejects unknown fields, invalid values, and unresolved matter references", async () => {
  const input = structuredClone(validImport);
  input.matters[0].unexpected = true;
  input.documents[0].matterId = "missing";
  input.events[0].eventType = "made-up";
  await withServer(async (base) => {
    const response = await fetch(`${base}/imports/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = await response.json();
    assert.equal(response.status, 422);
    assert.equal(result.valid, false);
    assert.deepEqual(new Set(result.diagnostics.map((item) => item.code)), new Set(["unknown_field", "unknown_matter", "invalid_enum"]));
  });
});

test("rejects impossible calendar timestamps and path-like filenames", async () => {
  const input = structuredClone(validImport);
  input.matters[0].openedAt = "2026-02-30T03:04:05Z";
  input.documents[0].filename = "../agreement.pdf";
  await withServer(async (base) => {
    const response = await fetch(`${base}/imports/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = await response.json();
    assert.equal(response.status, 422);
    assert.deepEqual(new Set(result.diagnostics.map((item) => item.code)), new Set(["invalid_timestamp", "invalid_filename", "unknown_matter"]));
  });
});

test("enforces content type, request-size, and method limits", async () => {
  await withServer(async (base) => {
    const wrongType = await fetch(`${base}/imports/validate`, { method: "POST", body: "{}" });
    assert.equal(wrongType.status, 415);
    const wrongMethod = await fetch(`${base}/imports/validate`);
    assert.equal(wrongMethod.status, 405);
    const tooLarge = await fetch(`${base}/imports/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: `"${"x".repeat(1_000_001)}"`,
    });
    assert.equal(tooLarge.status, 413);
  });
});

test("caps diagnostics and rejects oversized record collections", async () => {
  const input = { matters: Array.from({ length: 510 }, (_, index) => ({ id: `m${index}` })), documents: [], events: [] };
  await withServer(async (base) => {
    const response = await fetch(`${base}/imports/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = await response.json();
    assert.equal(response.status, 422);
    assert.ok(result.diagnostics.length <= 100);
    assert.equal(result.diagnosticsTruncated, true);
  });
});
