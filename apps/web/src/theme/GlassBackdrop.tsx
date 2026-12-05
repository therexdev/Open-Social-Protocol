import {useEffect, useRef} from 'react';
import {useSettings} from '../stores/settings';
import {isGlassTheme} from './palettes';
import {startGlassParallax} from './glassParallax';

export function GlassBackdrop() {
  const theme = useSettings(s => s.appearanceColor), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isGlassTheme(theme) && ref.current) return startGlassParallax(ref.current);
  }, [theme]);
  if (!isGlassTheme(theme)) return null;
  return <div ref={ref} className="glass-backdrop" aria-hidden="true">
    <span className="glass-backdrop-far"/>
    <span className="glass-backdrop-near"/>
  </div>;
}
