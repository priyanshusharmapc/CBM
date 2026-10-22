/**
 * R8 deterministic fake-account fixture (FAKE DATA ONLY).
 * Shapes covered: General chat, branchy chat (edit + regenerate), long chat (120 turns),
 * chat with file + image attachments (bytes present in the export), Project chat,
 * archived chat, starred chat, a chat deleted remotely after backup, a Project with
 * library Sources, and a disabled Library item.
 */
import { conversationIdentity, projectIdentity, projectSourceIdentity } from "../../../src/domain/identity.js";
import type { ArchiveInventoryObservation } from "../../../src/domain/archive-inventory.js";

type Node = { id: string; parent: string | null; children: string[]; message: Record<string, unknown> | null };
const T0 = 1_760_000_000; // fixed epoch seconds
function msg(id: string, role: string, parts: unknown[], t: number, contentType = "text"): Record<string, unknown> {
  return { id, author: { role, metadata: {} }, create_time: t, content: { content_type: contentType, parts }, metadata: {} };
}
function linear(convId: string, title: string, turns: Array<[string, string]>, t = T0) {
  const mapping: Record<string, Node> = { root: { id: "root", parent: null, children: [], message: null } };
  let prev = "root";
  turns.forEach(([role, text], i) => {
    const id = `${convId}-n${i}`;
    mapping[prev]!.children.push(id);
    mapping[id] = { id, parent: prev, children: [], message: msg(`${convId}-m${i}`, role, [text], t + i) };
    prev = id;
  });
  return { id: convId, conversation_id: convId, title, create_time: t, update_time: t + turns.length, current_node: prev, mapping };
}
export const IDS = {
  general: "fake-conv-general-0001",
  branchy: "fake-conv-branchy-0002",
  long: "fake-conv-long-0003",
  attach: "fake-conv-attach-0004",
  project: "fake-conv-project-0005",
  archived: "fake-conv-archived-0006",
  starred: "fake-conv-starred-0007",
  deleted: "fake-conv-deleted-0008",
  projectId: "g-p-fakeproject0001",
  sourceNote: "file-fakesource-note",
  sourceImage: "file-fakesource-image",
  attachPdf: "file-fakeattach-pdf",
  attachImage: "file-fakeattach-png",
} as const;

/** Branchy: user edited their first message (2 user siblings) and regenerated the answer on the edited branch (2 assistant siblings). */
export function branchyConversation() {
  const c = IDS.branchy;
  const mapping: Record<string, Node> = {
    root: { id: "root", parent: null, children: ["u1", "u1e"], message: null },
    u1: { id: "u1", parent: "root", children: ["a1"], message: msg("m-u1", "user", ["Fake question v1: list three colors."], T0) },
    a1: { id: "a1", parent: "u1", children: [], message: msg("m-a1", "assistant", ["Red, green, blue."], T0 + 1) },
    u1e: { id: "u1e", parent: "root", children: ["a2", "a2r"], message: msg("m-u1e", "user", ["Fake question v2 (edited): list three fruits."], T0 + 2) },
    a2: { id: "a2", parent: "u1e", children: [], message: msg("m-a2", "assistant", ["Apple, pear, plum."], T0 + 3) },
    a2r: { id: "a2r", parent: "u1e", children: ["u3"], message: msg("m-a2r", "assistant", ["Regenerated: mango, kiwi, fig."], T0 + 4) },
    u3: { id: "u3", parent: "a2r", children: ["a3"], message: msg("m-u3", "user", ["Thanks, fake follow-up."], T0 + 5) },
    a3: { id: "a3", parent: "u3", children: [], message: msg("m-a3", "assistant", ["You are welcome."], T0 + 6) },
  };
  return { id: c, conversation_id: c, title: "Fake Branchy Chat", create_time: T0, update_time: T0 + 6, current_node: "a3", mapping };
}
export function longConversation(turns = 120) {
  return linear(IDS.long, "Fake Long Chat", Array.from({ length: turns }, (_, i) => [i % 2 === 0 ? "user" : "assistant", `Fake turn ${String(i + 1).padStart(3, "0")}.`] as [string, string]));
}
export function attachmentConversation() {
  const c = IDS.attach;
  const mapping: Record<string, Node> = {
    root: { id: "root", parent: null, children: ["u"], message: null },
    u: { id: "u", parent: "root", children: ["a"], message: msg("m-u", "user", [
      "Fake request with a PDF and an image.",
      { content_type: "file_attachment", asset_pointer: `file-service://${IDS.attachPdf}`, name: "fake-invoice.pdf", mime_type: "application/pdf" },
      { content_type: "image_asset_pointer", asset_pointer: `file-service://${IDS.attachImage}`, size_bytes: 8, width: 2, height: 2 },
    ], T0, "multimodal_text") },
    a: { id: "a", parent: "u", children: [], message: msg("m-a", "assistant", ["Fake reply about the files."], T0 + 1) },
  };
  return { id: c, conversation_id: c, title: "Fake Attachment Chat", create_time: T0, update_time: T0 + 1, current_node: "a", mapping };
}
export const ATTACHMENT_BYTES: Record<string, string> = {
  [`files/${IDS.attachPdf}.pdf`]: "%PDF-1.4 fake",
  [`files/${IDS.attachImage}.png`]: "\u0089PNGfake",
};
export function exportConversations() {
  return [
    linear(IDS.general, "Fake General Chat", [["user", "Fake hello."], ["assistant", "Fake hi there."]]),
    branchyConversation(),
    longConversation(),
    attachmentConversation(),
    linear(IDS.project, "Fake Project Chat", [["user", "Fake project question."], ["assistant", "Fake project answer."]]),
    linear(IDS.archived, "Fake Archived Chat", [["user", "Fake old topic."], ["assistant", "Fake old answer."]]),
    linear(IDS.starred, "Fake Starred Chat", [["user", "Fake important."], ["assistant", "Fake noted."]]),
  ];
}
/** Live inventory observations (the deleted chat is intentionally absent remotely). */
export function inventoryObservations(): ArchiveInventoryObservation[] {
  const c = (id: string, title: string, scope: "general" | "projects" | "starred" | "archived", project?: string) =>
    ({ kind: "conversation", identity: conversationIdentity(id), displayTitle: title, scope, ...(project ? { projectIdentity: projectIdentity(project) } : {}) }) as ArchiveInventoryObservation;
  return [
    { kind: "project", identity: projectIdentity(IDS.projectId), displayName: "Fake Research Project", metadata: { fake: true } },
    c(IDS.general, "Fake General Chat", "general"),
    c(IDS.branchy, "Fake Branchy Chat", "general"),
    c(IDS.long, "Fake Long Chat", "general"),
    c(IDS.attach, "Fake Attachment Chat", "general"),
    c(IDS.starred, "Fake Starred Chat", "general"),
    c(IDS.starred, "Fake Starred Chat", "starred"),
    c(IDS.project, "Fake Project Chat", "projects", IDS.projectId),
    c(IDS.archived, "Fake Archived Chat", "archived"),
    { kind: "project-source", identity: projectSourceIdentity(IDS.sourceNote), projectIdentity: projectIdentity(IDS.projectId), displayName: "fake-notes.txt", mimeType: "text/plain" },
    { kind: "project-source", identity: projectSourceIdentity(IDS.sourceImage), projectIdentity: projectIdentity(IDS.projectId), displayName: "fake-diagram.png", mimeType: "image/png" },
    { kind: "conversation-attachment", identity: { assetId: IDS.attachPdf, providerId: IDS.attachPdf, fallbackIdentity: null }, conversationIdentity: conversationIdentity(IDS.attach), displayName: "fake-invoice.pdf", mimeType: "application/pdf" },
    { kind: "conversation-attachment", identity: { assetId: IDS.attachImage, providerId: IDS.attachImage, fallbackIdentity: null }, conversationIdentity: conversationIdentity(IDS.attach), displayName: "image.png", mimeType: "image/png" },
    { kind: "library-item", sourceId: "lib-fake-0001", displayName: "Fake Library Image" },
  ];
}
