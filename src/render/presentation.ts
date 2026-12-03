import type {
  NormalizedAssetReference,
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedJsonValue,
} from "../domain/normalized-content.js";

/**
 * Round 9: renderer-side evidence that is not part of the normalized source
 * model but is known when a conversation is accepted (stored attachment
 * files, the user's time zone, the product build). Nothing here changes
 * Normalized JSON; it only makes the human-readable transcripts complete.
 */
export interface RenderAssetEvidence {
  /** Path relative to the conversation folder, e.g. `Attachments/a.png`. */
  readonly relpath: string;
  /**
   * Archive-root path of the stored object (the index relpath). The normalized
   * envelope copies this as `archivePath` and does not rebuild the name.
   */
  readonly archiveRelpath?: string;
  readonly originalName: string | null;
  readonly mimeType: string | null;
  readonly byteSize: number;
  readonly sha256: string;
  /** Image bytes for DOCX embedding (optional). */
  readonly bytes?: Uint8Array;
}

export interface RenderPresentation {
  /** IANA time zone used for the readable local time (e.g. `Asia/Calcutta`). */
  readonly timeZone?: string;
  /** Evidence keyed by provider id and by source pointer. */
  readonly assets?: ReadonlyMap<string, RenderAssetEvidence>;
  /** Product build id recorded in the transcript metadata. */
  readonly buildId?: string;
  /** Project the conversation belongs to, for the reading-copy header line. */
  readonly projectName?: string | null;
}

export function assetEvidenceFor(
  presentation: RenderPresentation | undefined,
  asset: NormalizedAssetReference,
): RenderAssetEvidence | null {
  const assets = presentation?.assets;
  if (assets === undefined) {
    return null;
  }
  return (
    (asset.providerId === null ? undefined : assets.get(asset.providerId)) ??
    (asset.sourceId === null ? undefined : assets.get(asset.sourceId)) ??
    null
  );
}

export interface ConversationStatus {
  readonly archived: boolean | null;
  readonly starred: boolean | null;
  readonly pinned: boolean | null;
}

function flag(value: NormalizedJsonValue | undefined): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function topLevelExtras(
  conversation: NormalizedConversation,
): Record<string, NormalizedJsonValue> {
  const extras = conversation.sourceExtras;
  const top = extras === null ? undefined : extras.topLevelExtras;
  return typeof top === "object" && top !== null && !Array.isArray(top)
    ? (top as Record<string, NormalizedJsonValue>)
    : {};
}

/** Archived / starred / pinned as exposed by the provider record. */
export function conversationStatus(
  conversation: NormalizedConversation,
): ConversationStatus {
  const top = topLevelExtras(conversation);
  const pinnedTime = top.pinned_time;
  return {
    archived: flag(top.is_archived),
    // The provider sends `is_starred: null` for chats that are not starred.
    starred:
      flag(top.is_starred) ??
      ("is_starred" in top && top.is_starred === null ? false : null),
    pinned:
      typeof pinnedTime === "number"
        ? true
        : "pinned_time" in top && pinnedTime === null
          ? false
          : null,
  };
}

export function statusLabel(value: boolean | null): string {
  return value === null ? "unknown" : value ? "yes" : "no";
}

/**
 * Readable local time for a UTC ISO instant, e.g.
 * `2026-10-14 11:30:31 Asia/Calcutta (UTC+05:30)`. DST is resolved per
 * instant by Intl, so the offset is the one in force at that moment.
 */
export function localTimeLabel(
  utcIso: string,
  timeZone: string,
): string | null {
  const instant = Date.parse(utcIso);
  if (!Number.isFinite(instant)) {
    return null;
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(instant));
  } catch {
    return null;
  }
  const get = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const wall = Date.UTC(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    Number(get("hour")),
    Number(get("minute")),
    Number(get("second")),
  );
  // Intl exposes historical local-mean-time wall clocks but not the
  // sub-minute offset seconds that some zones used before standardisation.
  // Do not manufacture a rounded UTC offset for those instants: an explicit
  // LMT label is truthful and keeps the transcript from claiming false
  // minute precision.
  const offset =
    instant < Date.UTC(1900, 0, 1)
      ? "LMT"
      : (() => {
          const offsetMinutes = Math.round(
            (wall - Math.floor(instant / 1000) * 1000) / 60000,
          );
          const sign = offsetMinutes < 0 ? "-" : "+";
          const absolute = Math.abs(offsetMinutes);
          return (
            "UTC" +
            sign +
            String(Math.floor(absolute / 60)).padStart(2, "0") +
            ":" +
            String(absolute % 60).padStart(2, "0")
          );
        })();
  return (
    `${get("year")}-${get("month")}-${get("day")} ` +
    `${get("hour")}:${get("minute")}:${get("second")} ` +
    `${timeZone} (${offset})`
  );
}

/** Basename for display names that carry provider sandbox paths. */
export function displayBasename(name: string): string {
  const parts = name.split(/[\\/]/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? name;
}

import {
  timestampStatement,
  type SourceTimestamp,
} from "./human-readable-path.js";

/** Source timestamp statement plus a readable local time when a zone is known. */
export function stampText(
  label: string,
  stamp: SourceTimestamp,
  presentation: RenderPresentation | undefined,
): string {
  const base = timestampStatement(label, stamp);
  const zone = presentation?.timeZone;
  if (zone === undefined || stamp.derivedUtc === null || stamp.status === "unknown") {
    return base;
  }
  const local = localTimeLabel(stamp.derivedUtc, zone);
  return local === null ? base : `${base}; local time: ${local}`;
}

/**
 * Reader-facing timestamp for the standard transcripts: the readable time
 * first (local when a zone is known, otherwise the derived UTC instant),
 * followed by the exact provider source value, which every human-readable
 * output must carry. The Full Fidelity transcripts keep the long-form
 * statement with the UTC derivation spelled out.
 */
export function compactStampText(
  label: string,
  stamp: SourceTimestamp,
  presentation: RenderPresentation | undefined,
): string {
  if (stamp.status === "unknown" || stamp.source === null) {
    return `${label}: unknown`;
  }
  const zone = presentation?.timeZone;
  const local =
    stamp.derivedUtc !== null && zone !== undefined
      ? localTimeLabel(stamp.derivedUtc, zone)
      : null;
  const readable = local ?? stamp.derivedUtc;
  return readable === null
    ? `${label}: ${stamp.source}`
    : `${label}: ${readable} (source ${stamp.source})`;
}

/** REQ-OUT-027 reading copy: speaker label for a message role. */
export function readingSpeaker(role: string): string {
  switch (role) {
    case "user":
      return "You";
    case "assistant":
      return "ChatGPT";
    case "system":
      return "System";
    case "tool":
      return "Tool";
    default:
      return "Other";
  }
}

/** Model slug the provider recorded for the conversation, if any. */
export function conversationModel(conversation: NormalizedConversation): string | null {
  const slug = topLevelExtras(conversation).default_model_slug;
  return typeof slug === "string" && slug.trim().length > 0 ? slug.trim() : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Short reading-copy date such as `21 Sep 2026` (local when a zone is known).
 * Formatted here, not by Intl month names, so output is identical everywhere.
 * Null when the source has no usable timestamp; a date is never invented.
 */
export function readingDate(
  stamp: SourceTimestamp,
  presentation: RenderPresentation | undefined,
): string | null {
  if (stamp.status === "unknown" || stamp.derivedUtc === null) {
    return null;
  }
  const zone = presentation?.timeZone;
  const local = zone === undefined ? null : localTimeLabel(stamp.derivedUtc, zone);
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(local ?? stamp.derivedUtc);
  if (match === null) {
    return null;
  }
  return `${String(Number(match[3]))} ${MONTHS[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

/** True when two source timestamps carry the same provider value. */
export function sameStamp(left: SourceTimestamp, right: SourceTimestamp): boolean {
  return left.status === right.status && left.source === right.source;
}

/**
 * Reading-copy file size such as `12.3 KB` (REQ-OUT-027). Binary units,
 * one decimal above a kilobyte; exact byte counts stay in Full Fidelity.
 */
export function readableByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "size unknown";
  }
  if (bytes < 1024) {
    return `${String(Math.round(bytes))} ${Math.round(bytes) === 1 ? "byte" : "bytes"}`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit] ?? "TB"}`;
}

/** The few facts a reading copy shows for a file: name, type and size. */
export interface ReadingAssetFacts {
  readonly name: string | null;
  readonly mimeType: string | null;
  readonly size: string | null;
}

export function readingAssetFacts(
  asset: NormalizedAssetReference,
  evidence: RenderAssetEvidence | null,
): ReadingAssetFacts {
  const bytes = asset.byteSize ?? evidence?.byteSize ?? null;
  const storedLeaf = evidence?.relpath.split("/").pop() ?? null;
  return {
    name:
      asset.originalName ??
      evidence?.originalName ??
      (storedLeaf !== null && storedLeaf.length > 0 ? storedLeaf : null),
    mimeType: asset.mimeType ?? evidence?.mimeType ?? null,
    size: bytes === null ? null : readableByteSize(bytes),
  };
}

/**
 * REQ-OUT-027: a block the reading copy can show. Whitespace-only text is
 * not reading content (Full Fidelity still records the empty message).
 */
export function readingBlockVisible(block: NormalizedContentBlock): boolean {
  return block.kind !== "text" || block.text.trim().length > 0;
}
