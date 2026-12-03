# OpenSocial Chrome beta 0.8.0

This release matches the current OpenSocial website: black/green joined wordmark, new monogram icon, soft green glass controls, heart appreciation, and natural-size images and videos without padded frames. The side panel includes Feed, Friends, KAI, Messages and Profile, with Images, Videos, Groups, Wallet, Membership & credits and Browser connections in More.

## Install or update

Download OpenSocial-Chrome-Beta-0.8.0.zip from https://opensocial.online/browser-plugin and extract it into a permanent folder. Open chrome://extensions, enable Developer mode and choose Load unpacked, selecting the folder containing manifest.json.

To update an existing install, save unsent drafts, replace files in the same existing extension folder and press Reload on its card in chrome://extensions. Keep the extension installed and keep its folder path so Chrome retains the account, authorizations and local history. Refresh Facebook and X after reloading. A manual ZIP does not update itself.

This is a mainnet test release for desktop Chrome 116 or newer. Site access remains optional; the same existing Facebook/X permission prompts apply.

## What changed

- The extension panel uses the website's current shared styles and components, including heart animation, post action bubbles, comments sheet and post KAI flip. Tap the KAI button again or use Back to return to the post.
- KAI and Membership & credits have their own pages. Images and Videos are available in More.
- Facebook/X cards use the same heart artwork. One click adds appreciation; a second removes it. Legacy upvote/downvote controls and emoji menus are removed from these cards.
- Cards show the heart count and Earned OSAT total received from the indexer. Other historical reactions do not inflate the heart count.
- Images and regular feed videos fill their post width and retain their own proportions. Poll choices keep their boxes; the outer poll frame and footer divider are removed.
- Long post text uses inline … read more with formatted expansion.
- The Chrome icon uses the existing OpenSocial PWA monogram.

## Browser connections

In More → Browser connections, import/connect the account you want to use on Facebook/X, unlock its restricted device authorization and enable the sites you want. The panel and site connection retain their existing account separation; check the connected account when using multiple identities.

Facebook/X cards can react, answer polls, comment, share and play media inline. Private content still requires the connected reader's keys. Host pages only receive post identifiers and frame heights; private content stays in isolated extension frames.

OSAT auto-tipping preferences apply to shared posts in the OpenSocial side panel. The restricted Facebook/X inline heart does not transfer tokens. It records a heart and displays existing earnings; it does not silently authorize a payment.

## Test checklist

- Open the panel and confirm the OpenSocial logo, icon, green/white design and five navigation items.
- Switch Public/Private, browse Images/Videos, open comments and use Back to dismiss.
- Open KAI on a post, tap KAI again to flip back, then repeat with the browser's back action.
- Enable Facebook/X, refresh their feeds and test heart add/remove, comments, poll answers and sharing.
- Verify no Upvote/Downvote controls or old emoji chooser appear.
- Check both portrait and landscape images/videos: full width, natural proportions and no padded frame.
- Check an existing private post, lock the connection and confirm content and media are removed.
- Test one cross-post from each supported host and inspect Unfinished browser posts before retrying a delayed publication.

Automated validation does not replace testing against current signed-in Facebook/X pages, which can change their layouts independently.
