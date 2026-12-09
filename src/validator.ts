export const IMPORT_LIMITS = {
  bodyBytes: 1_000_000,
  recordsPerCollection: 500,
  totalRecords: 1_000,
  diagnostics: 100,
  idLength: 80,
  titleLength: 200,
  textLength: 1_000,
} as const;

export type LegalMatter = {
  id: string;
  title: string;
  client: string;
  status: "open" | "pending" | "closed";
  openedAt: string;
  closedAt?: string;
};

export type LegalDocument = {
  id: string;
  matterId: string;
  title: string;
  category: "pleading" | "contract" | "correspondence" | "evidence" | "other";
  filename: string;
  mediaType: "application/pdf" | "text/plain" | "image/jpeg" | "image/png";
  receivedAt: string;
};

export type LegalEvent = {
  id: string;
  matterId: string;
  eventType: "matter.created" | "matter.status_changed" | "document.added" | "deadline.set";
  occurredAt: string;
  actor: string;
  summary: string;
};

export type ImportDiagnostic = {
  path: string;
  code: string;
  message: string;
};

export type LegalImportReport = {
  valid: boolean;
  records: {
    matters: LegalMatter[];
    documents: LegalDocument[];
    events: LegalEvent[];
  };
  diagnostics: ImportDiagnostic[];
  diagnosticsTruncated: boolean;
};

const matterStatuses = new Set(["open", "pending", "closed"]);
const documentCategories = new Set(["pleading", "contract", "correspondence", "evidence", "other"]);
const mediaTypes = new Set(["application/pdf", "text/plain", "image/jpeg", "image/png"]);
const eventTypes = new Set(["matter.created", "matter.status_changed", "document.added", "deadline.set"]);
const matterKeys = ["id", "title", "client", "status", "openedAt", "closedAt"];
const documentKeys = ["id", "matterId", "title", "category", "filename", "mediaType", "receivedAt"];
const eventKeys = ["id", "matterId", "eventType", "occurredAt", "actor", "summary"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length <= IMPORT_LIMITS.idLength
    && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
}

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0
    && value.length <= maxLength && value === value.trim();
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone, , zoneHourText, zoneMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const validDay = month >= 1 && month <= 12 && day >= 1
    && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
  const validZone = zone === "Z" || (Number(zoneHourText) <= 23 && Number(zoneMinuteText) <= 59);
  return validDay && hour <= 23 && minute <= 59 && second <= 59 && validZone && Number.isFinite(Date.parse(value));
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: string[],
  path: string,
  report: (path: string, code: string, message: string) => void,
): boolean {
  let valid = true;
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      report(`${path}.${key}`, "unknown_field", "Field is not allowed by the schema.");
      valid = false;
    }
  }
  return valid;
}

export function validateLegalImport(
  input: unknown,
  existingMatterIds: ReadonlySet<string> = new Set<string>(),
): LegalImportReport {
  const diagnostics: ImportDiagnostic[] = [];
  let diagnosticsTruncated = false;
  const report = (path: string, code: string, message: string): void => {
    if (diagnostics.length < IMPORT_LIMITS.diagnostics) diagnostics.push({ path, code, message });
    else diagnosticsTruncated = true;
  };
  const records = { matters: [] as LegalMatter[], documents: [] as LegalDocument[], events: [] as LegalEvent[] };
  if (!isObject(input)) {
    report("$", "invalid_type", "Import must be a JSON object.");
    return { valid: false, records, diagnostics, diagnosticsTruncated };
  }

  exactKeys(input, ["matters", "documents", "events"], "$", report);
  for (const collection of ["matters", "documents", "events"] as const) {
    if (!Array.isArray(input[collection])) {
      report(collection, "required_array", "Collection must be an array.");
    }
  }

  const collections = ["matters", "documents", "events"] as const;
  const totalCount = collections.reduce((sum, name) => (
    sum + (Array.isArray(input[name]) ? input[name].length : 0)
  ), 0);
  if (totalCount > IMPORT_LIMITS.totalRecords) {
    report("$", "total_limit_exceeded", `Import may contain at most ${IMPORT_LIMITS.totalRecords} records.`);
  }

  const matterIds = new Set(existingMatterIds);
  const seenMatterIds = new Set<string>();
  const seenDocumentIds = new Set<string>();
  const seenEventIds = new Set<string>();

  const matterItems = Array.isArray(input.matters) ? input.matters : [];
  if (matterItems.length > IMPORT_LIMITS.recordsPerCollection) {
    report("matters", "collection_limit_exceeded", `Collection may contain at most ${IMPORT_LIMITS.recordsPerCollection} records.`);
  }
  matterItems.slice(0, IMPORT_LIMITS.recordsPerCollection).forEach((raw, index) => {
    const path = `matters[${index}]`;
    if (!isObject(raw)) {
      report(path, "invalid_type", "Matter must be an object.");
      return;
    }
    let valid = exactKeys(raw, matterKeys, path, report);
    if (!validId(raw.id)) { report(`${path}.id`, "invalid_id", "ID must use letters, numbers, '.', '_', ':', or '-'."); valid = false; }
    else if (seenMatterIds.has(raw.id) || existingMatterIds.has(raw.id)) { report(`${path}.id`, "duplicate_id", "Matter ID already exists."); valid = false; }
    else seenMatterIds.add(raw.id);
    if (!validText(raw.title, IMPORT_LIMITS.titleLength)) { report(`${path}.title`, "invalid_text", "Title must be a trimmed, non-empty string of at most 200 characters."); valid = false; }
    if (!validText(raw.client, IMPORT_LIMITS.titleLength)) { report(`${path}.client`, "invalid_text", "Client must be a trimmed, non-empty string of at most 200 characters."); valid = false; }
    if (typeof raw.status !== "string" || !matterStatuses.has(raw.status)) { report(`${path}.status`, "invalid_enum", "Status must be open, pending, or closed."); valid = false; }
    if (!validTimestamp(raw.openedAt)) { report(`${path}.openedAt`, "invalid_timestamp", "Timestamp must be an ISO 8601 date-time with a timezone."); valid = false; }
    if (raw.closedAt !== undefined && !validTimestamp(raw.closedAt)) { report(`${path}.closedAt`, "invalid_timestamp", "Timestamp must be an ISO 8601 date-time with a timezone."); valid = false; }
    if (valid) {
      const matter: LegalMatter = {
        id: raw.id as string,
        title: raw.title as string,
        client: raw.client as string,
        status: raw.status as LegalMatter["status"],
        openedAt: raw.openedAt as string,
        ...(raw.closedAt === undefined ? {} : { closedAt: raw.closedAt as string }),
      };
      records.matters.push(matter);
      matterIds.add(matter.id);
    }
  });

  const documentItems = Array.isArray(input.documents) ? input.documents : [];
  if (documentItems.length > IMPORT_LIMITS.recordsPerCollection) {
    report("documents", "collection_limit_exceeded", `Collection may contain at most ${IMPORT_LIMITS.recordsPerCollection} records.`);
  }
  documentItems.slice(0, IMPORT_LIMITS.recordsPerCollection).forEach((raw, index) => {
    const path = `documents[${index}]`;
    if (!isObject(raw)) { report(path, "invalid_type", "Document must be an object."); return; }
    let valid = exactKeys(raw, documentKeys, path, report);
    if (!validId(raw.id)) { report(`${path}.id`, "invalid_id", "ID must use letters, numbers, '.', '_', ':', or '-'."); valid = false; }
    else if (seenDocumentIds.has(raw.id)) { report(`${path}.id`, "duplicate_id", "Document ID is duplicated in this import."); valid = false; }
    else seenDocumentIds.add(raw.id);
    if (!validId(raw.matterId)) { report(`${path}.matterId`, "invalid_id", "Matter ID is invalid."); valid = false; }
    else if (!matterIds.has(raw.matterId)) { report(`${path}.matterId`, "unknown_matter", "Matter must exist in this import or already be registered."); valid = false; }
    if (!validText(raw.title, IMPORT_LIMITS.titleLength)) { report(`${path}.title`, "invalid_text", "Title must be a trimmed, non-empty string of at most 200 characters."); valid = false; }
    if (!validText(raw.filename, 255) || /[/\\]/.test(String(raw.filename))) { report(`${path}.filename`, "invalid_filename", "Filename must be a trimmed name without path separators and at most 255 characters."); valid = false; }
    if (typeof raw.category !== "string" || !documentCategories.has(raw.category)) { report(`${path}.category`, "invalid_enum", "Document category is not supported."); valid = false; }
    if (typeof raw.mediaType !== "string" || !mediaTypes.has(raw.mediaType)) { report(`${path}.mediaType`, "invalid_enum", "Media type is not supported."); valid = false; }
    if (!validTimestamp(raw.receivedAt)) { report(`${path}.receivedAt`, "invalid_timestamp", "Timestamp must be an ISO 8601 date-time with a timezone."); valid = false; }
    if (valid) {
      records.documents.push({
        id: raw.id as string,
        matterId: raw.matterId as string,
        title: raw.title as string,
        category: raw.category as LegalDocument["category"],
        filename: raw.filename as string,
        mediaType: raw.mediaType as LegalDocument["mediaType"],
        receivedAt: raw.receivedAt as string,
      });
    }
  });

  const eventItems = Array.isArray(input.events) ? input.events : [];
  if (eventItems.length > IMPORT_LIMITS.recordsPerCollection) {
    report("events", "collection_limit_exceeded", `Collection may contain at most ${IMPORT_LIMITS.recordsPerCollection} records.`);
  }
  eventItems.slice(0, IMPORT_LIMITS.recordsPerCollection).forEach((raw, index) => {
    const path = `events[${index}]`;
    if (!isObject(raw)) { report(path, "invalid_type", "Event must be an object."); return; }
    let valid = exactKeys(raw, eventKeys, path, report);
    if (!validId(raw.id)) { report(`${path}.id`, "invalid_id", "ID must use letters, numbers, '.', '_', ':', or '-'."); valid = false; }
    else if (seenEventIds.has(raw.id)) { report(`${path}.id`, "duplicate_id", "Event ID is duplicated in this import."); valid = false; }
    else seenEventIds.add(raw.id);
    if (!validId(raw.matterId)) { report(`${path}.matterId`, "invalid_id", "Matter ID is invalid."); valid = false; }
    else if (!matterIds.has(raw.matterId)) { report(`${path}.matterId`, "unknown_matter", "Matter must exist in this import or already be registered."); valid = false; }
    if (typeof raw.eventType !== "string" || !eventTypes.has(raw.eventType)) { report(`${path}.eventType`, "invalid_enum", "Event type is not supported."); valid = false; }
    if (!validTimestamp(raw.occurredAt)) { report(`${path}.occurredAt`, "invalid_timestamp", "Timestamp must be an ISO 8601 date-time with a timezone."); valid = false; }
    if (!validText(raw.actor, IMPORT_LIMITS.titleLength)) { report(`${path}.actor`, "invalid_text", "Actor must be a trimmed, non-empty string of at most 200 characters."); valid = false; }
    if (!validText(raw.summary, IMPORT_LIMITS.textLength)) { report(`${path}.summary`, "invalid_text", "Summary must be a trimmed, non-empty string of at most 1,000 characters."); valid = false; }
    if (valid) {
      records.events.push({
        id: raw.id as string,
        matterId: raw.matterId as string,
        eventType: raw.eventType as LegalEvent["eventType"],
        occurredAt: raw.occurredAt as string,
        actor: raw.actor as string,
        summary: raw.summary as string,
      });
    }
  });

  return {
    valid: diagnostics.length === 0 && !diagnosticsTruncated,
    records,
    diagnostics,
    diagnosticsTruncated,
  };
}
