/** Only the two decorative background layers move; cards and hit targets stay put. */
export function startGlassParallax(element: HTMLElement, win = window, doc = element.ownerDocument) {
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const pointer = win.matchMedia?.('(hover: hover) and (pointer: fine)');
  let stopMotion = () => {};
  const clear = () => {
    element.style.removeProperty('--glass-shift-x');
    element.style.removeProperty('--glass-shift-y');
  };
  const configure = () => {
    stopMotion();
    clear();
    if (reduced?.matches || doc.visibilityState === 'hidden') return;
    let frame: number | undefined, previous = 0;
    let x = 0, y = 0, mouseX = 0, mouseY = 0;
    let scrollY = win.scrollY;
    const target = () => ({ x: mouseX, y: mouseY - Math.sin(scrollY / 1700) * 68 });
    const animate = (time: number) => {
      frame = undefined;
      const to = target(), ease = 1 - Math.exp(-Math.min(64, previous ? time - previous : 16) / 110);
      previous = time;
      x += (to.x - x) * ease;
      y += (to.y - y) * ease;
      element.style.setProperty('--glass-shift-x', `${x.toFixed(2)}px`);
      element.style.setProperty('--glass-shift-y', `${y.toFixed(2)}px`);
      if (Math.abs(to.x - x) + Math.abs(to.y - y) > .08) frame = win.requestAnimationFrame(animate);
      else previous = 0;
    };
    const schedule = () => { if (frame === undefined) frame = win.requestAnimationFrame(animate); };
    const onScroll = (event: Event) => {
      // Capture nested scrolling in KAI, chat and menus as well as document scrolling.
      scrollY = event.target instanceof win.HTMLElement ? (event.target as HTMLElement).scrollTop : win.scrollY;
      schedule();
    };
    const onPointer = (event: PointerEvent) => {
      if (!pointer?.matches || event.pointerType !== 'mouse') return;
      mouseX = Math.max(-1, Math.min(1, event.clientX / Math.max(1, win.innerWidth) * 2 - 1)) * 18;
      mouseY = Math.max(-1, Math.min(1, event.clientY / Math.max(1, win.innerHeight) * 2 - 1)) * 12;
      schedule();
    };
    const resetPointer = () => { mouseX = 0; mouseY = 0; schedule(); };
    const onExit = (event: PointerEvent) => { if (!event.relatedTarget) resetPointer(); };
    doc.addEventListener('scroll', onScroll, {capture: true, passive: true});
    win.addEventListener('pointermove', onPointer, {passive: true});
    win.addEventListener('pointerout', onExit, {passive: true});
    win.addEventListener('blur', resetPointer);
    pointer?.addEventListener('change', resetPointer);
    if (scrollY) schedule();
    stopMotion = () => {
      if (frame !== undefined) win.cancelAnimationFrame(frame);
      doc.removeEventListener('scroll', onScroll, true);
      win.removeEventListener('pointermove', onPointer);
      win.removeEventListener('pointerout', onExit);
      win.removeEventListener('blur', resetPointer);
      pointer?.removeEventListener('change', resetPointer);
    };
  };
  reduced?.addEventListener('change', configure);
  doc.addEventListener('visibilitychange', configure);
  configure();
  return () => {
    stopMotion();
    reduced?.removeEventListener('change', configure);
    doc.removeEventListener('visibilitychange', configure);
    clear();
  };
}
