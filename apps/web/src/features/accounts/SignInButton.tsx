import type { ButtonHTMLAttributes } from "react";
// Official symbol supplied in the logo pack at https://metamask.com/assets.
import metamaskSymbol from "./metamask-symbol.svg";
import "./accounts.css";

export type SignInProvider = "google" | "facebook" | "x" | "metamask" | "email";
const names: Record<SignInProvider, string> = { google: "Google", facebook: "Facebook", x: "X", metamask: "MetaMask", email: "email" };

/** Provider marks identify the selected sign-in method; none load third-party code. */
export function ProviderIcon({ provider }: { provider: SignInProvider }) {
  if (provider === "metamask") return <img src={metamaskSymbol} width="20" height="20" alt="" aria-hidden="true" />;
  if (provider === "facebook") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#0866ff"/><path d="M13.7 21v-8.2h2.8l.4-3.2h-3.2v-2c0-.9.3-1.6 1.6-1.6H17V3.2c-.3 0-1.3-.2-2.4-.2-2.4 0-4 1.5-4 4.2v2.4H8v3.2h2.6V21Z" fill="#fff"/></svg>;
  if (provider === "x") return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.6 5.5 22H2.3l8.2-9.4L2.8 2h6.4l4.5 6.8L18.9 2Zm-1.1 18h1.7L8.2 3.9H6.4L17.8 20Z"/></svg>;
  if (provider === "email") return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>;
  return <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285f4" d="M43.6 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11c-.5 2.7-2 5-4.2 6.5v5.5h6.7c3.9-3.6 6.1-8.9 6.1-16Z"/><path fill="#34a853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.7-5.2c-1.8 1.2-4.1 1.9-6.8 1.9-5.3 0-9.8-3.6-11.4-8.4H5.7v5.4C9.1 39.5 16 44 24 44Z"/><path fill="#fbbc05" d="M12.6 27.4a12 12 0 0 1 0-6.8v-5.4H5.7a20 20 0 0 0 0 17.6l6.9-5.4Z"/><path fill="#ea4335" d="M24 12.2c3 0 5.6 1 7.7 3l5.8-5.8C34 6.1 29.5 4 24 4 16 4 9.1 8.5 5.7 15.2l6.9 5.4c1.6-4.8 6.1-8.4 11.4-8.4Z"/></svg>;
}

export function SignInButton({ provider, children, busy = false, disabled, className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { provider: SignInProvider; busy?: boolean }) {
  return <button {...props} type={type} className={`provider-sign-in-button ${className}`.trim()} disabled={disabled || busy} aria-busy={busy || undefined}>
    <span className="provider-sign-in-icon" aria-hidden="true">{busy ? <span className="spinner" /> : <ProviderIcon provider={provider}/>}</span>
    <span className="provider-sign-in-label">{children ?? `Continue with ${names[provider]}`}</span>
  </button>;
}
