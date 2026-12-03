import { hostedAccounts } from "../../api/hostedAccounts";
import { OAuthSignIn, type OAuthSignInProps } from "./OAuthSignIn";

export function XSignIn(props: OAuthSignInProps) {
  return <OAuthSignIn {...props} provider="x" statusFlow={hostedAccounts.xStatus} cancelFlow={hostedAccounts.xCancel} />;
}
