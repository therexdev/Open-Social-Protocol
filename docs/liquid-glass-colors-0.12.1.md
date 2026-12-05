# OpenSocial 0.12.1 — Liquid Glass in every color

Settings → Appearance & gestures → Themes now offers the original eleven choices: Green, Blue, Indigo, Purple, Rose, Coral, Amber, Olive, Slate, White and Black. All use the same rounded Liquid Glass material, floating shadows and layered scrolling background. There is no separate Prism Glass or Liquid Glass tile.

Each palette now colors the full material: background waves, translucent panels, edge reflections, shadows, controls and preview tiles. White uses neutral light glass and Black uses neutral smoked glass with light text and dark native controls. Neither mode inherits a mint backdrop. Existing color IDs remain valid. A saved selection of either retired standalone glass theme resolves to Green Liquid Glass without changing the user's network or security preferences.

## Corner correction

The glass rim now uses the panel's native rounded border and inset reflections. The independent masked/chamfered border overlay has been removed, eliminating a second corner silhouette. Image-card content uses the radius inside the same one-pixel border. Shadows remain outside the card; menus and ordinary post content are not clipped to create the rim.

The existing background parallax remains shared across colors and pauses when motion settles or the tab is hidden. System reduced-motion settings disable movement. Reduced transparency and missing backdrop filtering have solid-surface fallbacks in the selected palette.

## Install

Upload the contents of **OpenSocial-0.12.1-Liquid-Glass-Colors.zip** to the existing frontend root, including `.htaccess`, `sw.js`, `release.json` and the full `assets` folder. Retain older hashed assets for already-open tabs. Reopen OpenSocial and accept its app update so it loads the new CSS and version 0.12.1.

This frontend update includes the previous 0.12.0 and 0.11.1 changes. No additional server, database or contract update is required. Source branch: `codex/refractive-glass-themes`.

## Verification

Focused checks cover all eleven original choices, color persistence and cross-tab sync, material restoration before React loads, default/reset behavior, retirement of standalone glass IDs, retention of unrelated preferences, stable backdrop mounting across color changes, light/dark mode selection, text contrast through tinted surfaces, neutral White/Black backgrounds and existing motion lifecycle behavior. The mainnet production build checks TypeScript and runs the shipped-app smoke test against every theme.

Visual browser and physical-phone rendering have not been verified in this environment; the separate preview browser could not reach the workspace's local server during the preceding release. After upload, review the corrected card/image corners, light and dark controls, mobile menu and comment sheet at desktop and mobile widths.
