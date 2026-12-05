# Immersive Claims — frontend 0.14.3

Opening `/games/claims` now enters a dedicated viewport layout on desktop and mobile. The Claims menu replaces the social top bar and the game removes the sidebar, social bottom navigation, install prompts and promotional banners. Exit returns to the Games hub with normal navigation restored. The game menu includes Play, My claims, My calls, Head-to-head and creation on every Claims route.

Play uses one prediction per screen. Mobile cards extend edge to edge and to the bottom safe area, without the old heading, introduction, tabs, guide rows or page spacing. Long predictions scroll inside the card while dates and voting controls remain accessible. Compact status details retain automatic transaction reconciliation and the existing higher-Mana recovery. The author, deciding dates and vote counts remain visible.

Swiping can begin on the prediction text. Details are a separate link rather than an anchor over the main swipe target. Left means Disagree, right means Agree, and Skip advances without publishing a vote. Keyboard arrows and the labeled buttons remain available. Vertical scrolling and cancelled gestures do not vote. Successful votes dismiss the card with a brief animation; failures retain it. Reduced motion disables this animation. Inline feed claims keep their existing layout.

This release changes only the frontend. It retains the earlier prediction rules and Mana recovery. No additional server or blockchain update is required.

Verification: targeted game tests, production typecheck/build, and browser checks with local fixture predictions and intercepted network traffic. The browser checks cover portrait, small phones, landscape, desktop, long text, navigation, direct reloads, preview asset paths, and restoration of normal navigation. They never submit live transactions.
