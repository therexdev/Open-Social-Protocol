import { useEffect, type CSSProperties } from "react";

/** Original rounded, slightly asymmetric heart artwork shared by every appreciation particle. */
export function AppreciationHeart({ className = "" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <path d="M32 55C26 50 8 39 7 25C6 15 13 8 22 10C27 11 30 15 32 19C35 12 40 8 47 10C57 12 60 21 56 31C52 41 39 51 32 55Z" fill="currentColor"/>
    <path d="M15 24C15 19 18 16 22 17" stroke="white" strokeOpacity=".68" strokeWidth="3.5" strokeLinecap="round"/>
  </svg>;
}

export interface AppreciationCelebration { sequence: number; amount?: string; queued?: boolean }
export function AppreciationBurst({ celebration, onDone }: { celebration: AppreciationCelebration; onDone: () => void }) {
  useEffect(() => { const timer = window.setTimeout(onDone, 2300); return () => window.clearTimeout(timer); }, [celebration.sequence, onDone]);
  return <div className={`appreciation-burst${celebration.amount ? " has-tip" : ""}`} aria-hidden="true" data-appreciation-state={celebration.queued ? "queued" : celebration.amount ? "confirmed" : "heart"}>
    <div className="appreciation-art">
      <span className="appreciation-halo"/>
      <AppreciationHeart className="appreciation-main-heart"/>
      {Array.from({ length: 16 }, (_, index) => {
        const angle = index * Math.PI / 8, distance = 68 + index % 3 * 22;
        return <span key={index} className="appreciation-particle" style={{
          "--heart-x": `${Math.sin(angle) * distance}px`, "--heart-y": `${Math.cos(angle) * distance}px`,
          "--heart-turn": `${index % 2 ? 32 : -24}deg`, "--heart-size": `${12 + index % 4 * 4}px`,
          "--heart-delay": `${index % 3 * 25}ms`,
        } as CSSProperties}><AppreciationHeart/></span>;
      })}
    </div>
    <div className="appreciation-message">{celebration.amount ? <><span>Appreciated with</span><strong>{celebration.amount} OSAT!</strong></> : celebration.queued ? <><span>Appreciation</span><strong>queued</strong></> : <strong>Appreciated!</strong>}</div>
  </div>;
}
