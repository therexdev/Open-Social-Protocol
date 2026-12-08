// Disposable cross-runtime fixture signed by the independent Open Social service codec.
import {Base64,Base58,Protobuf} from "@koinos/sdk-as";
import {token} from "../proto/token";
export const ROTATED_SIGNER=Base58.decode("1BLz8fiAfYKyiXpk8Bf79Qa9ZXhGq3hxy7");
export function rotatedMembership():token.purchase_membership_arguments{return Protobuf.decode<token.purchase_membership_arguments>(Base64.decode("Cr0BCiIFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFEhkACzXw2pbfFDPq_6LPaU2C3Yjv8R6fceO8GhkAiCtotTmdMTyQZ_OEFgfmKMEtVCA8jEdNIhkAiCtotTmdMTyQZ_OEFgfmKMEtVCA8jEdNKAEwAjgBQIQHSLgXUIC0xMMhWIC8wZYLYiAJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCWiAlPfctjRw4Oj63LY0EkEftx3lHy7KZxIO3GBGjdjsZ3vwoUt139KWr6tQ1XdOIH8LbyqSkzZUVk5GSiF-ucGgLFIFJz_OJK3mi9J-nwUqKA=="),token.purchase_membership_arguments.decode);}
