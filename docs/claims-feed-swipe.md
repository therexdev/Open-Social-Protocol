# Feed prediction cards — 0.14.5

Claims in scrolling post lists now render as a standalone game card, with the
same glass styling, prediction, dates and circular Agree/Disagree controls as
Play. The extra social post header/frame is removed. A small Make a Claim button,
claim details, discussion and sharing remain available inside the card. The full
post page retains its social reactions and discussion.

The right/Agree then left/Disagree demonstration starts when at least 30% of the
card enters the reading area. Its prompt is positioned inside the stable card
frame, so both follow native page scrolling. Only the inner card transform moves;
neighboring posts keep their layout. IntersectionObserver pauses the animation
offscreen and resumes the same sequence on return. Hidden tabs pause it too.
There are no per-frame scroll listeners or layout measurements. Completed guides
do not repeat while the card remains mounted.

Vertical touch scrolling does not cancel the guide or record a vote. Horizontal
intent cancels the demonstration and permits the existing explicit voting action.
Claim swipes are excluded from the feed's Public/Private tab swipe handler. A
voted feed card returns to its place instead of leaving a gap. Reduced-motion
preferences use a static hint. Closed, unavailable or already-answered claims do
not start the automatic demonstration.

Validation covers viewport start/pause/resume, local feedback, vertical touch
scrolling, single deliberate votes, feed-tab isolation, and closed claims. Browser
checks use intercepted RPC/indexer fixtures; no live transactions are submitted.

This is a frontend-only release for `/dev/temp/DB568/`. Replace that folder's
frontend files with the complete ZIP, including `.htaccess`. Preserve browser
storage and any saved pending claim. No additional server or contract changes.
