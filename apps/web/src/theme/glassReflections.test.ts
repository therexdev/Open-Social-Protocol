import {afterEach, expect, it, vi} from 'vitest';
import {startGlassReflections} from './glassReflections';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });
function setup() {
  const queries = new Map<string, MediaQueryList>();
  vi.stubGlobal('matchMedia', vi.fn((q: string) => {
    if (!queries.has(q)) queries.set(q, Object.assign(new EventTarget(), {matches: q.includes('pointer: fine')} ) as MediaQueryList);
    return queries.get(q)!;
  }));
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { frames.set(++id, fn); return id; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(key => { frames.delete(key); });
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const scope = document.createElement('main');
  scope.innerHTML = '<article class="post"><button class="btn-primary"><span>Share</span></button></article><article class="post">Second</article>';
  document.body.append(scope);
  const posts = [...scope.querySelectorAll<HTMLElement>('.post')], button = scope.querySelector<HTMLButtonElement>('button')!;
  for (const el of [...posts, button]) vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({left: 10, top: 10, width: 100, height: 100} as DOMRect);
  const move = (el: Element, pointerType = 'mouse') => {
    const event = new MouseEvent('pointermove', {bubbles: true, composed: true, clientX: 90, clientY: 35});
    Object.defineProperty(event, 'pointerType', {value: pointerType}); el.dispatchEvent(event);
  };
  const flush = () => { const pending = [...frames.values()]; frames.clear(); for (const fn of pending) fn(16); };
  const change = (query: string, matches: boolean) => { const q = queries.get(query)!; Object.defineProperty(q, 'matches', {value: matches, configurable: true}); q.dispatchEvent(new Event('change')); };
  return {scope, posts, button, move, flush, frames, change, visibility};
}
it('batches pointer input, affects only hovered surfaces, and leaves clicks and idle time alone', () => {
  const f = setup(), stop = startGlassReflections(f.scope), click = vi.fn();
  f.button.addEventListener('click', click);
  f.move(f.button.firstElementChild!); f.move(f.button.firstElementChild!);
  expect(f.frames.size).toBe(1); f.flush();
  expect(f.button.style.getPropertyValue('--glass-light-x')).toBe('80.0%');
  expect(f.posts[0]!.style.getPropertyValue('--glass-light-y')).toBe('25.0%');
  expect(f.posts[1]!.style.length).toBe(0); expect(f.frames.size).toBe(0);
  f.button.click(); expect(click).toHaveBeenCalledOnce();
  f.move(f.posts[1]!); f.flush(); expect(f.button.style.length).toBe(0); expect(f.posts[0]!.style.length).toBe(0);
  stop(); expect(f.posts[1]!.style.length).toBe(0); f.move(f.button); expect(f.frames.size).toBe(0);
});
it('cleans up pending work on reduced motion, reduced transparency, coarse pointers, and hidden tabs', () => {
  const f = setup(), stop = startGlassReflections(f.scope);
  f.move(f.button, 'touch'); expect(f.frames.size).toBe(0);
  for (const [query, disabled, enabled] of [
    ['(prefers-reduced-motion: reduce)', true, false],
    ['(prefers-reduced-transparency: reduce)', true, false],
    ['(hover: hover) and (pointer: fine)', false, true],
  ] as const) {
    f.move(f.button); f.flush(); f.move(f.button); expect(f.frames.size).toBe(1);
    f.change(query, disabled); expect(f.frames.size).toBe(0); expect(f.button.style.length).toBe(0);
    f.move(f.button); expect(f.frames.size).toBe(0); f.change(query, enabled);
  }
  f.move(f.button); f.flush(); f.visibility.mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange'));
  expect(f.button.style.length).toBe(0); f.move(f.button); expect(f.frames.size).toBe(0); stop();
});
