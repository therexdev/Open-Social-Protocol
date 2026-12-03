import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SignInButton } from "./SignInButton";

it("keeps the accessible provider label while busy and prevents duplicate activation", async () => {
  const container = document.createElement("div"), root = createRoot(container), click = vi.fn();
  document.body.append(container);
  try {
    await act(async () => root.render(<SignInButton provider="facebook" busy onClick={click}/>));
    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Continue with Facebook");
    expect(button.getAttribute("aria-busy")).toBe("true"); expect(button.disabled).toBe(true);
    await act(async () => button.click()); expect(click).not.toHaveBeenCalled();
    await act(async () => root.render(<SignInButton provider="facebook" onClick={click}/>));
    await act(async () => button.click()); expect(click).toHaveBeenCalledTimes(1);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  } finally { await act(async () => root.unmount()); container.remove(); }
});

it("preserves email form submission and supplied labels", async () => {
  const container = document.createElement("div"), root = createRoot(container), submit = vi.fn();
  document.body.append(container);
  try {
    await act(async () => root.render(<form onSubmit={event => { event.preventDefault(); submit(); }}><SignInButton provider="email" type="submit">Send email confirmation</SignInButton></form>));
    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Send email confirmation");
    await act(async () => button.click()); expect(submit).toHaveBeenCalledTimes(1);
  } finally { await act(async () => root.unmount()); container.remove(); }
});
