import {afterEach,expect,it} from 'vitest';
import {createSettingsStore,startSettingsSync,SETTINGS_KEY} from '../stores/settings';
import {memoryStringStorage} from '../util/webStorage';
import {applyAppearance,startAppearance} from './appearance';
import {APPEARANCE_PALETTES,appearanceColor} from './palettes';
import {appearanceBootstrap} from '../../appearance-build';

afterEach(()=>{applyAppearance('green');localStorage.clear();});
it('keeps existing installs green, persists a choice and applies changes from another tab',()=>{
 const storage=memoryStringStorage(),store=createSettingsStore({storage});expect(store.getState().appearanceColor).toBe('green');
 const stop=startAppearance(store),stopSync=startSettingsSync(store);
 try{store.getState().update({appearanceColor:'black'});expect(document.documentElement.dataset.appearance).toBe('black');expect(document.documentElement.style.colorScheme).toBe('dark');expect(createSettingsStore({storage}).getState().appearanceColor).toBe('black');
 storage.setItem(SETTINGS_KEY,JSON.stringify({appearanceColor:'rose'}));window.dispatchEvent(new StorageEvent('storage',{key:SETTINGS_KEY}));expect(store.getState().appearanceColor).toBe('rose');expect(document.documentElement.style.colorScheme).toBe('light');expect(document.documentElement.style.getPropertyValue('--bg')).not.toBe('#111315');
 store.getState().reset();expect(document.documentElement.dataset.appearance).toBe('green');expect(document.documentElement.style.getPropertyValue('--palette-ink')).toBe('');
 }finally{stop();stopSync();}
});
it('restores dark mode before React and ignores invalid or broken saved preferences',()=>{
 document.head.innerHTML='<meta name="theme-color" content="#eef4f4"><meta name="color-scheme" content="light">';
 localStorage.setItem(SETTINGS_KEY,JSON.stringify({appearanceColor:'black'}));new Function(appearanceBootstrap())();expect(document.documentElement.dataset.appearance).toBe('black');expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#111315');
 applyAppearance('green');localStorage.setItem(SETTINGS_KEY,'{broken');new Function(appearanceBootstrap())();expect(document.documentElement.dataset.appearance).toBe('green');expect(appearanceColor('<script>')).toBe('green');
});
const luminance=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i]!,0);
const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
it('keeps every added palette readable on its surfaces and primary buttons',()=>{
 expect(APPEARANCE_PALETTES).toHaveLength(13);
 for(const p of APPEARANCE_PALETTES.filter(p=>p.id!=='green')){const v=p.variables;
  for(const surface of ['--surface','--surface-2','--accent-soft']){expect(contrast(v['--text']!,v[surface]!),`${p.id} text on ${surface}`).toBeGreaterThanOrEqual(4.5);expect(contrast(v['--muted']!,v[surface]!),`${p.id} secondary text on ${surface}`).toBeGreaterThanOrEqual(4.5);}
  for(const fill of ['--accent','--palette-accent-start','--palette-accent-end'])expect(contrast(v['--accent-text']!,v[fill]!),`${p.id} button`).toBeGreaterThanOrEqual(4.5);
 }
});

it('persists either glass theme, restores its material before paint, and fully leaves it for a saved color',()=>{
 const storage=memoryStringStorage(),store=createSettingsStore({storage}),stop=startAppearance(store);
 try{for(const [id,material] of [['prism-glass','prism'],['liquid-glass','liquid']] as const){
  store.getState().update({appearanceColor:id});
  expect(document.documentElement.dataset.glass).toBe(material);
  expect(createSettingsStore({storage}).getState().appearanceColor).toBe(id);
  localStorage.setItem(SETTINGS_KEY,storage.getItem(SETTINGS_KEY)!);
  applyAppearance('green');new Function(appearanceBootstrap())();
  expect(document.documentElement.dataset.appearance).toBe(id);
  expect(document.documentElement.dataset.glass).toBe(material);
  expect(document.documentElement.style.colorScheme).toBe('light');
 }
 store.getState().update({appearanceColor:'blue'});
 expect(document.documentElement.dataset.glass).toBeUndefined();
 expect(document.documentElement.style.getPropertyValue('--radius')).toBe('');
 expect(store.getState().appearanceColor).toBe('blue');
 store.getState().reset();expect(document.documentElement.dataset.appearance).toBe('green');
 }finally{stop();}
});
