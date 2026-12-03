import { useEffect, useState, type ComponentType } from "react";
import type { RichPostEditorProps } from "./RichPostEditor";

type EditorComponent = ComponentType<RichPostEditorProps>;
let loaded: EditorComponent | undefined;
let pending: Promise<EditorComponent> | undefined;

/** Keep the editor and its document engine out of the reading path. Multiple
 * editors (including poll answers) share one download; a failed load can retry. */
export function loadRichPostEditor() {
  if (loaded) return Promise.resolve(loaded);
  return pending ??= import("./RichPostEditor").then(module => {
    loaded = module.RichPostEditor;
    return loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function RichPostEditor(props: RichPostEditorProps) {
  const [Editor, setEditor] = useState<EditorComponent | undefined>(() => loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    void loadRichPostEditor().then(component => {
      if (active) setEditor(() => component);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  if (Editor) return <Editor {...props} />;
  return <div className={`rich-post-editor${props.compact ? " rich-post-compact" : ""}`}>
    <div id={props.id} className="rich-post-content" role="status" aria-live="polite" aria-busy={!failed}>
      {failed ? <><p>The editor could not load. Check your connection and try again.</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Retry editor</button></> : "Loading editor…"}
    </div>
  </div>;
}
