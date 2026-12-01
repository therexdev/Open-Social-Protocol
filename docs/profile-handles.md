# Registered profile handles

Open Social keeps the display name independent from an optional Koinos Nicknames
handle. Signup offers both fields. Existing users can edit them on their profile
or under Settings → Your account → Display name and handle.

- Without a handle, the URL remains `/u/<wallet-address>`.
- A linked handle gives the public URL `/@handle`. Guests can open it directly.
- Account-address links remain valid and open the verified custom URL when one
  is available. Posts, friendships, messaging keys and membership remain tied to
  the account. Existing mentions continue to reference the account address.
- Address redirects read the account's current signed profile directly, including
  hosted documents, so a missing or stale indexed handle cannot block them.
  Temporary read failures retry after the RPC cooldown; the address page stays
  usable while waiting. Redirects preserve the selected tab and replace the
  browser history entry, and copied profile links use the verified handle.
- Clearing the handle field switches the profile back to its address URL without
  burning or transferring the nickname. There is no automatic name migration.
- Claims and profile writes are submitted in one atomic transaction. Taken or
  similar names fail before signup; a racing claim reverts the whole transaction.

## Registry and validation

The integration pins Koinos mainnet chain
`EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==` and registry
`1KD9Es7LBBjA1FY3ViCgQJ7e6WH1ipKbhz`. Other networks retain address URLs.
The ABI wire fields are from the original MIT-licensed Nicknames implementation:
<https://github.com/joticajulian/koinos-contracts-as/tree/2beceae497a7e96ece6c0b817c7aeb1f1bafde72/contracts/nicknames>.

`osp.envelope.profile.handle` is an optional string at field 8. Profile documents
continue to use the existing content storage and hash verification. No OSP
contract deployment is needed for this additive document field.

To resolve an Open Social handle, the current NFT owner, its current destination,
and the profile's explicit signed handle preference must agree. A nickname
pointing at somebody else's account is not an identity claim. Repointing or
transferring a name does not move the old profile's history to another account.
Existing names pointing elsewhere must be managed in the registry before linking;
Open Social does not silently redirect their incoming payments or transfer them.

The published Nicknames source contains administrative override paths. Reading
the registry's ABI and records does not prove that deployed administrative
authority is disabled. Handles remain optional aliases; they are never used for
authentication, membership authorization, encryption, or reaction-tip recipients.
This change does not add name-based wallet transfers.

## Rollout

1. Build the schema, SDK and sponsor from this branch:
   `node scripts/build.mjs packages/proto packages/sdk apps/sponsor`.
2. Restart the existing sponsor with this build and its existing mainnet
   configuration. The default policy includes only `nicknames.mint`. If using
   `OSP_SPONSOR_ALLOWLIST`, add `nicknames:mint` to the existing override.
   The sponsor's normal registration process updates its advertised allowlist.
   Check `/healthz` includes `nicknames.mint` in `allowed`.
3. Build the frontend:
   `VITE_OSP_NETWORK=mainnet node scripts/build.mjs apps/web`.
   Publish the complete `apps/web/dist` folder, including `.htaccess`.
   Existing Apache/LiteSpeed SPA rewrites already cover `/@handle` deep links.
4. Test optional signup, an available handle, an already-owned handle, a taken
   handle, a similar name, and clearing a handle. Open the custom URL while
   signed out and retain an old `/u/<address>` link for comparison.

The sponsor accepts a single canonical mint to the signing account only alongside
that account's identity registration or profile update. Both operations consume
the same account's existing daily Mana allowance. Standalone/bulk minting,
registry transfers, approvals and administration are not funded. Deploy the
sponsor update before offering new sponsored handle registrations in the frontend.

No nickname was registered, transferred or redirected as part of development.
