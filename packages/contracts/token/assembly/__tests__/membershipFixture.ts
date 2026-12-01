// Cross-runtime quote signed by a disposable test key, never a deployment key.
import { Base64, Base58, Protobuf } from "@koinos/sdk-as";
import { token } from "../proto/token";
export const QUOTE_TIME: u64 = 1801396800000;
export const QUOTE_SIGNER = Base58.decode("1ArRebh6P4eJNPFZ2oCqdMPSUL5C5xtrKz");
export const QUOTE_CHAIN = Base64.decode("BQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQ==");
export function signedMembership(): token.purchase_membership_arguments { return new token.purchase_membership_arguments(Protobuf.decode<token.membership_quote>(Base64.decode("CiIFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFEhkACzXw2pbfFDPq_6LPaU2C3Yjv8R6fceO8GhkAiCtotTmdMTyQZ_OEFgfmKMEtVCA8jEdNIhkAiCtotTmdMTyQZ_OEFgfmKMEtVCA8jEdNKAEwATgDQIgOSOgHUICkp9oGWIDGho8BYiAHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2iAlPfctjRw4LuJ3bY0"), token.membership_quote.decode), Base64.decode("IENkj3nt8J_NU9-GA0BamWhEDJSCDjvXCfBjSb4Yc-4ZJ6oon1ILyEV-4SfMRGUVBGiyYO1dKQcOvgM5uUAwWFo=")); }
