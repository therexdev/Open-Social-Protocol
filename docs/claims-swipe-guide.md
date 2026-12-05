# Claims swipe guide — 0.14.4

The Play screen uses a rounded feed-style card fitted between the game menu and
a small bottom Make a Claim button. The existing full-screen game navigation,
claim recovery, voting rules, and contract configuration remain in place.

On the first loaded card of each Play visit, a three-second presentation moves
the card right with a centered Agree prompt, then left with Disagree. This
presentation never invokes a voting or transaction function. Pointer interaction
cancels it; the small replay button can show it again. Reduced-motion preferences
replace the demonstration with a static swipe hint.

A valid swipe or Agree/Disagree tap immediately shows the same centered prompt
and animates the card offscreen. The next claim appears only after the existing
submission function succeeds. A failed submission restores the current card and
shows the error; the existing pending-action recovery remains available.

The bottom Make a Claim button stays outside the card transform and opens the
existing prediction composer, retaining the current claim as response context.
Long predictions scroll within the card without moving the game menu or controls.

Validation: 38 focused games tests, TypeScript/Vite production build and dist
smoke check, plus browser checks at 1440×1000, 390×844, 320×568 and 844×390.
Browser fixtures intercept all remote requests; no live votes are submitted.

Deployment: replace the contents of `/dev/temp/DB568/` with the complete frontend
ZIP, including `.htaccess`. Keep browser storage to preserve saved pending
actions. This release requires no additional server or blockchain changes.
