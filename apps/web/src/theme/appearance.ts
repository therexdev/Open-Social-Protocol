import {APPEARANCE_PALETTES,APPEARANCE_VARIABLES,appearanceColor} from './palettes';
import type {SettingsStore} from '../stores/settings';

export function applyAppearance(value:unknown,doc=document){
  const palette=APPEARANCE_PALETTES.find(p=>p.id===appearanceColor(value))!,root=doc.documentElement;
  root.dataset.appearance=palette.id;root.style.colorScheme=palette.mode;
  if(palette.glass)root.dataset.glass=palette.glass;else delete root.dataset.glass;
  for(const name of APPEARANCE_VARIABLES)root.style.removeProperty(name);
  for(const [name,color] of Object.entries(palette.variables))root.style.setProperty(name,color);
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content',palette.background);
  doc.querySelector('meta[name="color-scheme"]')?.setAttribute('content',palette.mode);
}
/** Apply once before React mounts, then follow local updates and cross-tab sync. */
export function startAppearance(store:SettingsStore){
  applyAppearance(store.getState().appearanceColor);
  return store.subscribe((next,previous)=>{if(next.appearanceColor!==previous.appearanceColor)applyAppearance(next.appearanceColor);});
}
