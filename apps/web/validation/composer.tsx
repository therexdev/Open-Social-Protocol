// Local validation only. The runner substitutes transport/session modules;
// these are the production composer, editor, modal, controls and styles.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { ComposerForm } from "../src/features/composer/ComposerForm";
import { Card } from "../src/components/ui";
import { applyAppearance } from "../src/theme/appearance";
import "../src/theme/appearance.css";
import "../src/styles.css";
import "../src/glass.css";
import "../src/theme/refractive.css";
import "../src/theme/glassReflections.css";
import "../src/alive.css";
import "../src/features/feed/collection-media.css";

applyAppearance(new URLSearchParams(location.search).get("theme") ?? "green");
createRoot(document.getElementById("root")!).render(<StrictMode><MemoryRouter>
  <main className="main"><div className="page composer-page"><Card className="composer-card"><ComposerForm/></Card></div></main>
</MemoryRouter></StrictMode>);
