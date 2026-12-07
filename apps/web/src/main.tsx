import {startAppearance} from "./theme/appearance";
import "./theme/appearance.css";
import { startPwa } from "./pwa/state";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { appBase } from "./util/appPath";
import { App } from "./App";
import { startAutoLock, useVault } from "./vault/store";
import { startSettingsSync, useSettings } from "./stores/settings";
import "./styles.css";
import "./glass.css";
import "./features/media/videos.css";
import "./theme/refractive.css";
import "./theme/glassReflections.css";

startAutoLock(useVault);
startSettingsSync(useSettings);
startAppearance(useSettings);

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter basename={appBase}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

startPwa();

import "./alive.css";
import "./features/media/post-media.css";
import "./theme/glassInteractions.css";
import "./theme/classic.css";
