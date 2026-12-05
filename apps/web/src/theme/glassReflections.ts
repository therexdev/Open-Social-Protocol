/** Move only the highlights on the hovered control and its enclosing panels.
 * One frame per input batch; no idle animation, global repaint, or touch handler. */
const reflectiveSurfaces = [
  '.card', '.post:not(.reel-post)', '.rail-card', '.activity-card', '.toast', '.quick-composer', '.topbar', '.sidebar',
  '.dialog', '.conversation-sheet', '.btn-primary', '.btn-default', '.chat-send', '.icon-button', '.header-search',
  '.sidebar-toggle', '.compose-entry', '.feed-view-control', '.feed-switch', '.feed-switch-position',
  '.sidebar .nav-item.active', '.more-menu .nav-item.active', '.chip-public', '.rail-topics > a',
].join(',');
const properties = ['--glass-light-x', '--glass-light-y'];

export function startGlassReflections(scope: HTMLElement, win = window, doc = scope.ownerDocument) {
  if (!win.matchMedia) return () => {};
  const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
  const transparency = win.matchMedia('(prefers-reduced-transparency: reduce)');
  const pointer = win.matchMedia('(hover: hover) and (pointer: fine)');
  let stopInput = () => {};
  const configure = () => {
    stopInput();
    if (motion.matches || transparency.matches || !pointer.matches || doc.visibilityState === 'hidden') return;
    let frame: number | undefined;
    let hovered: HTMLElement[] = [], painted: HTMLElement[] = [];
    let x = 0, y = 0;
    const clear = (elements: HTMLElement[]) => { for (const el of elements) for (const key of properties) el.style.removeProperty(key); };
    const draw = () => {
      frame = undefined;
      const current = hovered.filter(el => el.isConnected);
      // Read geometry before writing styles to avoid a layout read/write loop.
      const locations = current.map(el => {
        const rect = el.getBoundingClientRect();
        return {el, x: Math.max(6, Math.min(94, (x - rect.left) / Math.max(1, rect.width) * 100)),
          y: Math.max(6, Math.min(94, (y - rect.top) / Math.max(1, rect.height) * 100))};
      });
      clear(painted.filter(el => !current.includes(el)));
      for (const point of locations) {
        point.el.style.setProperty(properties[0]!, `${point.x.toFixed(1)}%`);
        point.el.style.setProperty(properties[1]!, `${point.y.toFixed(1)}%`);
      }
      painted = current;
    };
    const schedule = () => { if (frame === undefined) frame = win.requestAnimationFrame(draw); };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      hovered = event.composedPath().filter((el): el is HTMLElement =>
        el instanceof win.HTMLElement && scope.contains(el) && el.matches(reflectiveSurfaces)
      ).slice(0, 3);
      if (!hovered.length && !painted.length) return;
      x = event.clientX; y = event.clientY; schedule();
    };
    const reset = () => { hovered = []; if (painted.length) schedule(); };
    const onExit = (event: PointerEvent) => { if (!event.relatedTarget) reset(); };
    doc.addEventListener('pointermove', onMove, {passive: true});
    doc.addEventListener('pointerout', onExit, {passive: true});
    // Reset after scrolling rather than leave a shine under the previous pointer position.
    doc.addEventListener('scroll', reset, {capture: true, passive: true});
    win.addEventListener('blur', reset);
    stopInput = () => {
      if (frame !== undefined) win.cancelAnimationFrame(frame);
      clear(painted);
      doc.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerout', onExit);
      doc.removeEventListener('scroll', reset, true);
      win.removeEventListener('blur', reset);
    };
  };
  for (const query of [motion, transparency, pointer]) query.addEventListener('change', configure);
  doc.addEventListener('visibilitychange', configure);
  configure();
  return () => {
    stopInput();
    for (const query of [motion, transparency, pointer]) query.removeEventListener('change', configure);
    doc.removeEventListener('visibilitychange', configure);
  };
}
