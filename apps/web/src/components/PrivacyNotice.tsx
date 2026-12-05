import { appPath } from "../util/appPath";
import { Icon } from "./Icon";
import "./privacy-links.css";

/** A document link, rather than a router link, keeps the policy readable without the app. */
export function PrivacyPolicyLink({ newTab = false, footer = false }: { newTab?: boolean; footer?: boolean }) {
  return <a className={footer ? "privacy-policy-link privacy-footer-link" : "privacy-policy-link"} href={appPath("privacy/")} aria-label="Privacy Policy" title="Privacy Policy"
    {...(newTab && { target: "_blank", rel: "noopener noreferrer", "aria-label": "Privacy Policy (opens in a new tab)", title: "Opens in a new tab" })}>
    {footer && <Icon name="shield" size={18} />}<span>Privacy Policy</span>
  </a>;
}

export function PrivacyNotice() {
  return <p className="privacy-notice">Read our <PrivacyPolicyLink newTab /> for details about your accounts, content, and privacy choices.</p>;
}
