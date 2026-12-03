import "../shared/bootstrap";
import { createRoot } from "react-dom/client";
import { EmbeddedPost } from "./Post";
import "../../../web/src/alive.css";
import "./style.css";
import { installCardTheme } from "./theme";

installCardTheme();
createRoot(document.getElementById("root")!).render(<EmbeddedPost />);
