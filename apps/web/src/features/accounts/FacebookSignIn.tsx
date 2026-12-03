import { hostedAccounts } from "../../api/hostedAccounts";
import { OAuthSignIn, type OAuthSignInProps } from "./OAuthSignIn";

export function FacebookSignIn(props: OAuthSignInProps) {
  return <OAuthSignIn {...props} provider="facebook" statusFlow={hostedAccounts.facebookStatus} cancelFlow={hostedAccounts.facebookCancel} />;
}
