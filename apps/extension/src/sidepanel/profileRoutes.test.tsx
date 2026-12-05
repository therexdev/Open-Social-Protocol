import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useParams } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ExtensionRoutes } from "./App";
import { resolveHandleProfile } from "../../../web/src/features/profile/profileHandle";

const protocol = vi.hoisted(() => ({}));
vi.mock("../../../web/src/api/services", () => ({ useServices: () => ({ protocol }) }));
vi.mock("../../../web/src/features/profile/profileHandle", () => ({ resolveHandleProfile: vi.fn(), readProfileRedirect: vi.fn(), consumeProfileRedirect: vi.fn() }));
vi.mock("../../../web/src/features/profile/ProfilePage", () => ({
  ProfilePage: ({ resolvedAccount }: { resolvedAccount?: string }) => {
    const { account } = useParams();
    return <div data-account={resolvedAccount ?? account}>Public profile</div>;
  },
}));
vi.mock("../../../web/src/features/feed/FeedPage", () => ({ FeedPage: () => <div>Feed</div> }));

it.each(["/@Mike-Milas", "/u/wallet-address"])("opens %s as a profile inside the extension", async path => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.mocked(resolveHandleProfile).mockResolvedValue("wallet-address");
  const box = document.createElement("div"), root = createRoot(box);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[path]}><ExtensionRoutes/></MemoryRouter>));
    expect(box.querySelector("[data-account]")?.getAttribute("data-account")).toBe("wallet-address");
    expect(box.textContent).not.toContain("Feed");
    if (path.startsWith("/@")) {
      expect(resolveHandleProfile).toHaveBeenCalledExactlyOnceWith(protocol, "mike-milas");
    } else {
      expect(resolveHandleProfile).not.toHaveBeenCalled();
    }
  } finally {
    await act(async () => root.unmount());
    vi.clearAllMocks();
  }
});
