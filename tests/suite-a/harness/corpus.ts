export const SUITE_A_SCALE_TIERS =
  Object.freeze([100, 1_000, 5_000, 10_000] as const);

export interface SuiteAConversationFixture {
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly title: string;
  readonly active: boolean;
  readonly starred: boolean;
  readonly archived: boolean;
  readonly messageCount: number;
  readonly attachmentCount: number;
  readonly sourceCount: number;
  readonly bodySample: string;
}

export interface SuiteACorpus {
  readonly seed: number;
  readonly count: number;
  readonly conversations:
    readonly SuiteAConversationFixture[];
  readonly totalMessages: number;
  readonly totalAttachments: number;
  readonly totalSources: number;
  readonly titleCharacters: number;
  readonly bodyCharacters: number;
}

function nextState(state: number): number {
  let value = state | 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  return value | 0;
}

function positive(state: number): number {
  return state >>> 0;
}

const UNICODE_SAMPLES = Object.freeze([
  "alpha",
  "βeta",
  "हिंदी",
  "日本語",
  "emoji 😀🚀",
  "supplementary 𐀀",
  "slashes / backslashes \\",
  "reserved CON PRN AUX",
  "dots... spaces   ",
  "math ∑∫√",
]);

export function generateSuiteACorpus(
  count: number,
  seed: number,
): SuiteACorpus {
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new TypeError("count must be a positive safe integer");
  }
  if (!Number.isSafeInteger(seed)) {
    throw new TypeError("seed must be a safe integer");
  }

  const conversations: SuiteAConversationFixture[] = [];
  let state = seed | 0;
  let totalMessages = 0;
  let totalAttachments = 0;
  let totalSources = 0;
  let titleCharacters = 0;
  let bodyCharacters = 0;

  for (let index = 0; index < count; index += 1) {
    state = nextState(state + index + 1);
    const value = positive(state);
    const unicode =
      UNICODE_SAMPLES[value % UNICODE_SAMPLES.length]!;
    const projectNumber =
      index % 5 === 0 ? index % 37 : -1;
    const messageCount = 2 + (value % 97);
    const attachmentCount = value % 7;
    const sourceCount =
      projectNumber >= 0 ? value % 5 : 0;
    const repeated =
      1 + (value % 8);
    const bodySample =
      `seed=${String(seed)} index=${String(index)} ${unicode} ` +
      "long-response-segment ".repeat(repeated);
    const title =
      `Suite A ${String(index).padStart(5, "0")} ${unicode} ` +
      "title ".repeat(1 + (value % 4));

    totalMessages += messageCount;
    totalAttachments += attachmentCount;
    totalSources += sourceCount;
    titleCharacters += title.length;
    bodyCharacters += bodySample.length;

    conversations.push(
      Object.freeze({
        conversationId:
          `suite-a-conversation-${String(index).padStart(5, "0")}`,
        projectId:
          projectNumber >= 0
            ? `suite-a-project-${String(projectNumber).padStart(2, "0")}`
            : null,
        title,
        active: index % 11 !== 0,
        starred: index % 7 === 0,
        archived: index % 11 === 0,
        messageCount,
        attachmentCount,
        sourceCount,
        bodySample,
      }),
    );
  }

  return Object.freeze({
    seed,
    count,
    conversations: Object.freeze(conversations),
    totalMessages,
    totalAttachments,
    totalSources,
    titleCharacters,
    bodyCharacters,
  });
}

export function corpusFingerprint(
  corpus: SuiteACorpus,
): string {
  let hash = 2166136261 >>> 0;
  const consume = (value: string): void => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  };

  consume(String(corpus.seed));
  consume(String(corpus.count));
  for (const conversation of corpus.conversations) {
    consume(conversation.conversationId);
    consume(conversation.projectId ?? "");
    consume(conversation.title);
    consume(String(conversation.messageCount));
    consume(String(conversation.attachmentCount));
    consume(String(conversation.sourceCount));
    consume(conversation.bodySample);
  }

  return hash.toString(16).padStart(8, "0");
}
