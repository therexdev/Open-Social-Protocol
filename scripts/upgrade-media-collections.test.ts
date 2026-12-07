import test from "node:test";
import assert from "node:assert/strict";
import { validateMediaCollectionUpgrade } from "./upgrade-media-collections.ts";
const target={chainId:"mainnet",expectedChainId:"mainnet",address:"publications",signer:"publications",payer:"payer",identity:"identity",expectedIdentity:"identity",relationships:"relationships",expectedRelationships:"relationships",library:{version:1,quote_reference_version:1,hosted_manifest_version:1,post_visibility_version:1}};
test("collection upgrade retains the existing contract, payer separation, dependency wiring and protocol",()=>{
 validateMediaCollectionUpgrade(target);
 for(const patch of [{chainId:"testnet"},{signer:"new-contract"},{payer:"publications"},{identity:"other"},{relationships:"other"},{library:{...target.library,media_collection_version:2}}])assert.throws(()=>validateMediaCollectionUpgrade({...target,...patch}));
});
