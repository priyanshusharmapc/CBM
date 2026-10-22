import { describe, expect, it } from "vitest";
import { planConversationAttachmentPath, planArchiveLayout } from "../../../src/archive/path-planner.js";
import { PORTABLE_PRODUCTION_PATH_BUDGET } from "../../../src/application/production-archive-runtime.js";
import { conversationIdentity } from "../../../src/domain/identity.js";

// BUG-R8-14 (live archive 83): uploaded images carry a provider "name" shaped like a
// sandbox path ("user-<id>/<hex32>/tmp/<file>.png"). The planner flattened the slashes and
// the leaf budget then cut the tail, storing "attachment_user-<id> <hex32> tm" — the original
// filename and its extension were lost. Fixture values are fake but length-identical.
const LIVE_SHAPED = "user-AAAAAAAAAAAAAAAAAAAAAAAA/0123456789abcdef0123456789abcdef/tmp/invoice.png";
const plan = (name: string) =>
  planConversationAttachmentPath({ conversationRoot: "General/Conv", originalFilename: name, budget: PORTABLE_PRODUCTION_PATH_BUDGET });

describe("BUG-R8-14: attachment stored names keep the original filename and extension", () => {
  it("a path-shaped provider name stores its basename", () => {
    expect(plan(LIVE_SHAPED).storedName).toBe("attachment_invoice.png");
    expect(plan(LIVE_SHAPED).relativePath).toBe("General/Conv/Attachments/attachment_invoice.png");
    expect(plan(LIVE_SHAPED).originalName).toBe(LIVE_SHAPED);
  });
  it("backslash paths also store their basename", () => {
    expect(plan("C:\\Users\\x\\fake_invoice_page-1.png").storedName).toBe("attachment_fake_invoice_page-1.png");
  });
  it("ordinary names are unchanged", () => {
    expect(plan("fake-invoice(1).pdf").storedName).toBe("attachment_fake-invoice(1).pdf");
    expect(plan("file_00000000f0a881f9aff7c5238a6538bb").storedName).toBe("attachment_file_00000000f0a881f9aff7c5238a6538bb");
  });
  it("a name with no basename falls back to the whole sanitized name", () => {
    expect(plan("folder/").storedName).toBe("attachment_folder");
  });
  it("over-budget names are shortened in the stem and keep the extension", () => {
    const stored = plan("B".repeat(180) + ".pdf").storedName;
    const max = PORTABLE_PRODUCTION_PATH_BUDGET.maxSegmentLength - PORTABLE_PRODUCTION_PATH_BUDGET.collisionSuffixReserve;
    expect(stored).toBe("attachment_" + "B".repeat(max - "attachment_".length - 4) + ".pdf");
    expect(stored.length).toBe(max);
  });
  it("layout planning uses the same rule", () => {
    const layout = planArchiveLayout({
      budget: PORTABLE_PRODUCTION_PATH_BUDGET,
      generalConversations: [{ identity: conversationIdentity("c"), originalTitle: "T", attachmentOriginalFilenames: [LIVE_SHAPED] }],
    });
    expect(layout.generalConversations[0]!.attachments.map((a) => a.storedName)).toEqual(["attachment_invoice.png"]);
  });
});
