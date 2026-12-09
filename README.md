# ECO Legal Import Validator

Strict, dependency-light TypeScript validation for legal matter, document, and event imports. The service validates the whole batch without storing or silently modifying submitted records and returns accepted records alongside bounded, path-addressed diagnostics.

## Run locally

Requires Node.js 22 or later.

```powershell
npm ci
npm run build
npm start
```

By default the service listens on `127.0.0.1:4173`. Override with `PORT` and `HOST`.

## API

- `GET /health`
- `POST /imports/validate` — send a JSON object with `matters`, `documents`, and `events` arrays.

Each record uses an explicit schema; unknown properties are rejected. Matter IDs referenced by documents and events must exist in the same batch. IDs are unique within each collection. Timestamps must include an ISO 8601 timezone. A valid batch receives `200`; schema or relationship diagnostics receive `422`. Requests are capped at 1 MB, 500 rows per collection, 1,000 rows total, and 100 returned diagnostics. `diagnosticsTruncated` reports when additional diagnostics were omitted.

Example:

```powershell
curl.exe -H "Content-Type: application/json" -d "{\"matters\":[{\"id\":\"matter-1\",\"title\":\"Contract dispute\",\"client\":\"Northwind\",\"status\":\"open\",\"openedAt\":\"2026-01-02T03:04:05Z\"}],\"documents\":[],\"events\":[]}" http://127.0.0.1:4173/imports/validate
```

See [the architecture notes](docs/architecture.md) for field schemas and response semantics.

## Quality checks

```powershell
npm run lint
npm run check
npm test
npm run build
```

## Scope

This is a validation service, not a document store or a legal advice system. It does not persist uploaded content, perform malware scanning, or claim to establish legal sufficiency.
