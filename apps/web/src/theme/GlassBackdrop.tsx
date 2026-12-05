import {useEffect, useRef} from 'react';
import {startGlassParallax} from './glassParallax';

export function GlassBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) return startGlassParallax(ref.current);
  }, []);
  return <div ref={ref} className="glass-backdrop" aria-hidden="true">
    <span className="glass-backdrop-far"/>
    <span className="glass-backdrop-near"/>
  </div>;
}
