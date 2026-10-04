import type {
  NormalizedConversation,
  NormalizedJsonObject,
  NormalizedJsonValue,
  NormalizedMessage,
} from "../domain/normalized-content.js";

export const HUMAN_READABLE_PATH_VERSION = "t034-1" as const;

export interface SourceTimestamp {
  readonly status: "present" | "unknown";
  readonly source: string | null;
  readonly derivedUtc: string | null;
}

export interface PromptTextBlock {
  readonly text: string;
}

export interface HumanReadableMessage {
  readonly message: NormalizedMessage;
  readonly messageNumber: number;
  readonly exchangeNumber: number;
  readonly markdownAnchor: string;
  readonly docxBookmark: string;
  readonly created: SourceTimestamp;
  readonly updated: SourceTimestamp;
}

export interface PromptIndexEntry {
  readonly messageNumber: number;
  readonly exchangeNumber: number;
  readonly markdownAnchor: string;
  readonly docxBookmark: string;
  readonly messageId: string;
  readonly textBlocks: readonly PromptTextBlock[];
}

export type ActivePathDesignation =
  | {
      readonly status: "provider-designated";
      readonly currentNodeId: string;
      readonly activePathNodeIds: readonly string[];
    }
  | { readonly status: "not-designated" }
  | { readonly status: "unusable" };

export interface HumanReadableProjection {
  readonly designation: ActivePathDesignation;
  readonly messages: readonly HumanReadableMessage[];
  readonly prompts: readonly PromptIndexEntry[];
  readonly omittedMessageIds: readonly string[];
  readonly conversationCreated: SourceTimestamp;
  readonly conversationUpdated: SourceTimestamp;
}

const UNKNOWN_TIMESTAMP: SourceTimestamp = Object.freeze({
  status: "unknown",
  source: null,
  derivedUtc: null,
});

export function projectHumanReadablePath(
  conversation: NormalizedConversation,
): HumanReadableProjection {
  const designation = readDesignation(conversation.sourceExtras);
  const selected = selectMessages(conversation.messages, designation);
  const numbered = assignNumbers(selected.messages);
  const prompts = numbered
    .filter((entry) => entry.message.role.role === "user")
    .map((entry) => ({
      messageNumber: entry.messageNumber,
      exchangeNumber: entry.exchangeNumber,
      markdownAnchor: entry.markdownAnchor,
      docxBookmark: entry.docxBookmark,
      messageId: entry.message.messageId,
      textBlocks: Object.freeze(
        entry.message.content.flatMap((block) =>
          block.kind === "text"
            ? [Object.freeze({ text: block.text })]
            : [],
        ),
      ),
    }));
  return Object.freeze({
    designation,
    messages: Object.freeze(numbered),
    prompts: Object.freeze(prompts),
    omittedMessageIds: Object.freeze(selected.omittedMessageIds),
    conversationCreated: readConversationTimestamp(
      conversation.sourceExtras,
      "createTime",
      "create_time",
    ),
    conversationUpdated: readConversationTimestamp(
      conversation.sourceExtras,
      "updateTime",
      "update_time",
    ),
  });
}

export function activePathStatement(
  projection: HumanReadableProjection,
): string {
  if (projection.designation.status === "provider-designated") {
    return (
      "Active path: provider-designated current node " +
      projection.designation.currentNodeId +
      "."
    );
  }
  if (projection.designation.status === "unusable") {
    return "Active path: unknown. Branch evidence was present but not a usable provider path, so no path was invented and normalized message order was kept.";
  }
  return "Active path: not designated. No provider current-node path was present, so none was invented. Messages stay in normalized array order.";
}

export function omissionStatement(
  projection: HumanReadableProjection,
): string {
  if (projection.designation.status !== "provider-designated") {
    return "Off-path omission: not applied.";
  }
  if (projection.omittedMessageIds.length === 0) {
    return "Off-path messages omitted: 0.";
  }
  return (
    "Off-path or unlinked messages omitted from this transcript: " +
    String(projection.omittedMessageIds.length) +
    " (" +
    projection.omittedMessageIds.join(", ") +
    "). Full content remains in Normalized Conversation.json and was not truncated."
  );
}

export function timestampStatement(
  label: string,
  stamp: SourceTimestamp,
): string {
  if (stamp.status === "unknown" || stamp.source === null) {
    return label + ": unknown";
  }
  if (stamp.derivedUtc === null) {
    return label + ": " + stamp.source;
  }
  return (
    label +
    ": " +
    stamp.source +
    "; UTC derived from source seconds: " +
    stamp.derivedUtc
  );
}

function assignNumbers(
  messages: readonly NormalizedMessage[],
): HumanReadableMessage[] {
  const numbered: HumanReadableMessage[] = [];
  let exchange = 0;
  let previousWasUser = false;
  for (const message of messages) {
    const isUser = message.role.role === "user";
    if (numbered.length === 0) {
      exchange = 1;
    } else if (isUser && !previousWasUser) {
      exchange += 1;
    }
    const messageNumber = numbered.length + 1;
    numbered.push({
      message,
      messageNumber,
      exchangeNumber: exchange,
      markdownAnchor: "message-" + String(messageNumber),
      docxBookmark: "message" + String(messageNumber),
      created: readMessageTimestamp(message, "createTime", "create_time"),
      updated: readMessageTimestamp(message, "updateTime", "update_time"),
    });
    previousWasUser = isUser;
  }
  return numbered;
}

function selectMessages(
  messages: readonly NormalizedMessage[],
  designation: ActivePathDesignation,
): {
  readonly messages: readonly NormalizedMessage[];
  readonly omittedMessageIds: readonly string[];
} {
  if (designation.status !== "provider-designated") {
    return {
      messages,
      omittedMessageIds: [],
    };
  }
  const byNode = new Map<string, NormalizedMessage[]>();
  const pathIds = new Set(designation.activePathNodeIds);
  for (const message of messages) {
    const nodeId = linkedNodeId(message, pathIds);
    if (nodeId === null) {
      continue;
    }
    const group = byNode.get(nodeId);
    if (group === undefined) {
      byNode.set(nodeId, [message]);
    } else {
      group.push(message);
    }
  }
  const selected: NormalizedMessage[] = [];
  const used = new Set<NormalizedMessage>();
  for (const nodeId of designation.activePathNodeIds) {
    const group = byNode.get(nodeId);
    if (group === undefined) {
      continue;
    }
    for (const message of group) {
      if (used.has(message)) {
        continue;
      }
      used.add(message);
      selected.push(message);
    }
  }
  return {
    messages: selected,
    omittedMessageIds: messages
      .filter((message) => !used.has(message))
      .map((message) => message.messageId),
  };
}

function linkedNodeId(
  message: NormalizedMessage,
  pathIds: ReadonlySet<string>,
): string | null {
  const sourceNodeId = extraString(message.sourceExtras, "sourceNodeId");
  if (sourceNodeId !== null) {
    return sourceNodeId;
  }
  if (pathIds.has(message.messageId)) {
    return message.messageId;
  }
  return null;
}

function readDesignation(
  extras: NormalizedJsonObject | null,
): ActivePathDesignation {
  if (extras === null || !Object.hasOwn(extras, "branchTree")) {
    return { status: "not-designated" };
  }
  const branchTree = jsonObject(extras.branchTree);
  if (branchTree === null) {
    return { status: "unusable" };
  }
  const currentNodeId = extraString(branchTree, "currentNodeId");
  const activePath = branchTree.activePathNodeIds;
  if (currentNodeId === null || !isNonEmptyStringArray(activePath)) {
    return { status: "unusable" };
  }
  return {
    status: "provider-designated",
    currentNodeId,
    activePathNodeIds: activePath,
  };
}

function readConversationTimestamp(
  extras: NormalizedJsonObject | null,
  primary: string,
  alternate: string,
): SourceTimestamp {
  return readKeyedTimestamp(extras, primary, alternate);
}

function readMessageTimestamp(
  message: NormalizedMessage,
  primary: string,
  alternate: string,
): SourceTimestamp {
  return readKeyedTimestamp(message.sourceExtras, primary, alternate);
}

function readKeyedTimestamp(
  extras: NormalizedJsonObject | null,
  primary: string,
  alternate: string,
): SourceTimestamp {
  if (extras === null) {
    return UNKNOWN_TIMESTAMP;
  }
  if (Object.hasOwn(extras, primary)) {
    return readTimestamp(extras[primary]);
  }
  if (Object.hasOwn(extras, alternate)) {
    return readTimestamp(extras[alternate]);
  }
  return UNKNOWN_TIMESTAMP;
}

function readTimestamp(
  value: NormalizedJsonValue | undefined,
): SourceTimestamp {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Object.freeze({
      status: "present",
      source: Object.is(value, -0) ? "-0" : String(value),
      derivedUtc: deriveUtc(value),
    });
  }
  if (typeof value === "string" && value.length > 0) {
    return Object.freeze({
      status: "present",
      source: value,
      derivedUtc: null,
    });
  }
  return UNKNOWN_TIMESTAMP;
}

function deriveUtc(seconds: number): string | null {
  const milliseconds = seconds * 1000;
  if (!Number.isFinite(milliseconds)) {
    return null;
  }
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  try {
    return date.toISOString();
  } catch {
    return null;
  }
}

function jsonObject(
  value: NormalizedJsonValue | undefined,
): NormalizedJsonObject | null {
  if (
    value === undefined ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }
  return value as NormalizedJsonObject;
}

function isNonEmptyStringArray(
  value: NormalizedJsonValue | undefined,
): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item): item is string =>
        typeof item === "string" && item.length > 0,
    )
  );
}

function extraString(
  extras: NormalizedJsonObject | null,
  key: string,
): string | null {
  if (extras === null) {
    return null;
  }
  const value = extras[key];
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  return value;
}
