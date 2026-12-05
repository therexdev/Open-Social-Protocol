import {afterEach, expect, it, vi} from 'vitest';
import {startGlassParallax} from './glassParallax';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.innerHTML='';});

function fixture(reduce=false,fine=true){
  const reduced=new EventTarget() as EventTarget & {matches:boolean},pointer=new EventTarget() as EventTarget & {matches:boolean};
  reduced.matches=reduce;pointer.matches=fine;
  vi.stubGlobal('matchMedia',vi.fn((q:string)=>q.includes('reduced-motion')?reduced:pointer));
  let now=0,id=0;
  const frames=new Map<number,FrameRequestCallback>();
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(callback=>{frames.set(++id,callback);return id;});
  vi.spyOn(window,'cancelAnimationFrame').mockImplementation(handle=>{frames.delete(handle);});
  vi.spyOn(window,'scrollY','get').mockReturnValue(0);
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  const element=document.createElement('div');document.body.append(element);
  const scroll=document.createElement('div');document.body.append(scroll);
  const move=()=>{const event=new MouseEvent('pointermove',{clientX:window.innerWidth,clientY:window.innerHeight});Object.defineProperty(event,'pointerType',{value:'mouse'});window.dispatchEvent(event);};
  const settle=()=>{for(let n=0;n<200&&frames.size;n++){const pending=[...frames.values()];frames.clear();for(const callback of pending)callback(now+=16);}expect(frames.size).toBe(0);};
  return {element,scroll,frames,reduced,visibility,move,settle};
}

it('eases captured nested scrolling and mouse input, settles without an idle loop, and cleans up',()=>{
  const f=fixture(),stop=startGlassParallax(f.element);
  f.scroll.scrollTop=1800;f.scroll.dispatchEvent(new Event('scroll'));f.move();f.settle();
  expect(parseFloat(f.element.style.getPropertyValue('--glass-shift-x'))).toBeGreaterThan(17);
  expect(parseFloat(f.element.style.getPropertyValue('--glass-shift-y'))).toBeLessThan(-40);
  stop();expect(f.element.style.length).toBe(0);
  f.move();f.scroll.dispatchEvent(new Event('scroll'));expect(f.frames.size).toBe(0);
});

it('uses scroll only on touch devices and cancels work immediately when reduced motion changes',()=>{
  const f=fixture(false,false),stop=startGlassParallax(f.element);
  f.move();expect(f.frames.size).toBe(0);
  f.scroll.scrollTop=1000;f.scroll.dispatchEvent(new Event('scroll'));expect(f.frames.size).toBe(1);
  f.reduced.matches=true;f.reduced.dispatchEvent(new Event('change'));
  expect(f.frames.size).toBe(0);expect(f.element.style.length).toBe(0);
  f.scroll.dispatchEvent(new Event('scroll'));expect(f.frames.size).toBe(0);
  f.reduced.matches=false;f.reduced.dispatchEvent(new Event('change'));
  f.scroll.dispatchEvent(new Event('scroll'));f.settle();
  expect(parseFloat(f.element.style.getPropertyValue('--glass-shift-x'))).toBe(0);
  expect(parseFloat(f.element.style.getPropertyValue('--glass-shift-y'))).toBeLessThan(0);
  stop();
});

it('starts static for reduced motion and suspends all movement in a hidden tab',()=>{
  const f=fixture(true),stop=startGlassParallax(f.element);
  f.move();expect(f.frames.size).toBe(0);
  f.reduced.matches=false;f.reduced.dispatchEvent(new Event('change'));f.move();expect(f.frames.size).toBe(1);
  f.visibility.mockReturnValue('hidden');document.dispatchEvent(new Event('visibilitychange'));
  expect(f.frames.size).toBe(0);expect(f.element.style.length).toBe(0);
  f.move();expect(f.frames.size).toBe(0);
  f.visibility.mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'));f.move();f.settle();
  expect(parseFloat(f.element.style.getPropertyValue('--glass-shift-x'))).toBeGreaterThan(0);
  stop();
});
