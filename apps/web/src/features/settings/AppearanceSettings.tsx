import type {CSSProperties} from 'react';
import {Card} from '../../components/ui';
import {Icon} from '../../components/Icon';
import {useSettings} from '../../stores/settings';
import {APPEARANCE_PALETTES} from '../../theme/palettes';
import '../../theme/appearance.css';

export function AppearanceSettings(){
  const selected=useSettings(s=>s.appearanceColor??'green'),update=useSettings(s=>s.update);
  return <Card title="Themes"><p className="appearance-description">Liquid Glass, in your color. Your choice is saved on this device.</p>
    <fieldset className="appearance-options"><legend className="sr-only">OpenSocial theme</legend>
      {APPEARANCE_PALETTES.map(p=><label key={p.id} className="appearance-choice" data-selected={selected===p.id} style={{'--choice-accent':p.accent,'--choice-background':p.background,'--choice-ink':p.variables['--accent-text'],'--choice-panel':p.variables['--glass-panel-start'],'--choice-rim':p.variables['--glass-panel-border'],'--choice-shadow':p.variables['--glass-shade'],'--choice-wave':p.variables['--glass-far-end']} as CSSProperties}>
        <input className="sr-only" type="radio" name="appearance-theme" value={p.id} checked={selected===p.id} onChange={()=>update({appearanceColor:p.id})}/>
        <span className="appearance-theme-preview" aria-hidden="true"><span className="appearance-preview-toolbar"/><span className="appearance-preview-panel"/><span className="appearance-preview-panel is-small"/><span className="appearance-preview-check">{selected===p.id&&<Icon name="check" size={17}/>}</span></span>
        <span className="appearance-choice-name">{p.label}</span><small>{'note' in p?p.note:'Liquid Glass'}</small>
      </label>)}
    </fieldset>
  </Card>;
}
