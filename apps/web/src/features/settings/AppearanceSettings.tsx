import type {CSSProperties} from 'react';
import {Card} from '../../components/ui';
import {Icon} from '../../components/Icon';
import {useSettings} from '../../stores/settings';
import {APPEARANCE_PALETTES} from '../../theme/palettes';
import '../../theme/appearance.css';

export function AppearanceSettings(){
  const selected=useSettings(s=>s.appearanceColor??'green'),update=useSettings(s=>s.update);
  return <Card title="Color"><p className="appearance-description">Choose a color for OpenSocial. Your choice is saved on this device.</p>
    <fieldset className="appearance-options"><legend className="sr-only">Appearance color</legend>
      {APPEARANCE_PALETTES.map(p=><label key={p.id} className="appearance-choice" data-selected={selected===p.id} style={{'--choice-accent':p.accent,'--choice-background':p.background,'--choice-ink':p.mode==='dark'?'#14191d':'#ffffff'} as CSSProperties}>
        <input className="sr-only" type="radio" name="appearance-color" value={p.id} checked={selected===p.id} onChange={()=>update({appearanceColor:p.id})}/>
        <span className="appearance-swatch" aria-hidden="true"><span>{selected===p.id&&<Icon name="check" size={17}/>}</span></span>
        <span className="appearance-choice-name">{p.label}</span><small>{'note' in p?p.note:'Soft color'}</small>
      </label>)}
    </fieldset>
  </Card>;
}
