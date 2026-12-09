# Architecture

## Validation flow

`POST /imports/validate` bounds the incoming stream before parsing JSON, then passes the unknown input to a pure TypeScript validator. The validator checks object shapes, exact keys, field bounds, enums, ISO 8601 timestamps, per-collection and total record limits, duplicate IDs, and matter references. It returns valid normalized records for inspection but never persists or mutates the request. A batch with any diagnostic is invalid; callers should not treat its partial `records` as an accepted import.

Diagnostics contain a JSON-style `path`, stable `code`, and a human-readable `message`. At most 100 are returned to cap response size. Collection overflow and truncation are explicitly reported.

## Schemas

- Matter: `id`, `title`, `client`, `status` (`open`, `pending`, `closed`), `openedAt`, optional `closedAt`.
- Document: `id`, `matterId`, `title`, `category`, `filename`, `mediaType`, `receivedAt`.
- Event: `id`, `matterId`, `eventType`, `occurredAt`, `actor`, `summary`.

Document categories are `pleading`, `contract`, `correspondence`, `evidence`, and `other`; accepted media types are PDF, plain text, JPEG, and PNG. Event types are `matter.created`, `matter.status_changed`, `document.added`, and `deadline.set`.

## Runtime boundaries

The Node HTTP adapter has no runtime dependencies. It accepts JSON only, limits request bodies to 1 MB, returns `400` for malformed JSON, `413` for oversized payloads, `415` for other media types, and `422` for schema diagnostics. `GET /health` is intentionally independent of import data.
