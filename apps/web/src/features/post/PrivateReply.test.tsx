import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AUDIENCE } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import type { ComposerFormProps } from "../composer/ComposerForm";
import { PrivateReply } from "./PrivateReply";

const fixture = vi.hoisted(() => ({ editor: undefined as ComposerFormProps | undefined,
  content: { status: "decrypted", content: { share_with: ["comment-author", "another-reader"] } } }));
vi.mock("../../api/services", () => ({ useServices: () => ({}) }));
vi.mock("../../vault/context", () => ({ useVault: (pick: (state: unknown) => unknown) => pick({ session: { identity: { account: "comment-author" } } }) }));
vi.mock("../feed/usePostContent", () => ({ usePostContent: () => fixture.content }));
vi.mock("../composer/ComposerForm", () => ({ ComposerForm: (props: ComposerFormProps) => { fixture.editor = props; return <div>Reply editor</div>; } }));

it("moves an older public comment into the current private thread audience while preserving its edit identity", async () => {
  const container = document.createElement("div"), root = createRoot(container);
  const parent = { postId: "parent", contentHash: "current-private-version", author: "parent-author", audience: AUDIENCE.CUSTOM } as PostView;
  const original: ComposerFormProps = { edit: { postId: "comment", previousVersion: "original-public-version", versionNumber: 2, text: "Updated reply", audience: AUDIENCE.EVERYONE }, defaultAudience: AUDIENCE.EVERYONE };
  try {
    await act(async () => root.render(<PrivateReply post={parent} editor={original} docked onSubmitted={() => {}} onCancel={() => {}}/>));
    expect(fixture.editor).toMatchObject({ defaultAudience: AUDIENCE.CUSTOM, audienceLocked: true, replyTo: "parent", dockedReply: true,
      edit: { ...original.edit, audience: AUDIENCE.CUSTOM }, replyGuard: { parentHash: parent.contentHash } });
    expect(fixture.editor!.selectedAccounts).toEqual(["parent-author", "comment-author", "another-reader"]);
    expect(original.edit!.audience).toBe(AUDIENCE.EVERYONE);
  } finally { await act(async () => root.unmount()); }
});
