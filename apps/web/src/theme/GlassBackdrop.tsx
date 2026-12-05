import {useEffect, useRef} from 'react';
import {startGlassParallax} from './glassParallax';
import {startGlassReflections} from './glassReflections';

export function GlassBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const stopParallax = startGlassParallax(ref.current);
    const stopReflections = ref.current.parentElement ? startGlassReflections(ref.current.parentElement) : () => {};
    return () => { stopParallax(); stopReflections(); };
  }, []);
  return <div ref={ref} className="glass-backdrop" aria-hidden="true">
    <span className="glass-backdrop-far"/>
    <span className="glass-backdrop-near"/>
  </div>;
}
