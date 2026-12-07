import {afterEach,expect,it} from 'vitest';
import {createSettingsStore,startSettingsSync,SETTINGS_KEY} from '../stores/settings';
import {memoryStringStorage} from '../util/webStorage';
import {applyAppearance,startAppearance} from './appearance';
import {APPEARANCE_PALETTES,appearanceColor} from './palettes';
import {appearanceBootstrap} from '../../appearance-build';

afterEach(()=>{applyAppearance('green');localStorage.clear();});

it('keeps existing color choices and cross-tab sync while applying Liquid Glass to defaults and resets',()=>{
 const storage=memoryStringStorage(),store=createSettingsStore({storage});
 expect(store.getState().appearanceColor).toBe('green');
 const stop=startAppearance(store),stopSync=startSettingsSync(store);
 try{
  expect(document.documentElement.dataset.glass).toBe('liquid');
  store.getState().update({appearanceColor:'black'});
  expect(document.documentElement.style.colorScheme).toBe('dark');
  expect(createSettingsStore({storage}).getState().appearanceColor).toBe('black');
  storage.setItem(SETTINGS_KEY,JSON.stringify({appearanceColor:'rose'}));
  window.dispatchEvent(new StorageEvent('storage',{key:SETTINGS_KEY}));
  expect(store.getState().appearanceColor).toBe('rose');
  expect(document.documentElement.dataset.glass).toBe('liquid');
  expect(document.documentElement.style.colorScheme).toBe('light');
  store.getState().reset();
  expect(document.documentElement.dataset.appearance).toBe('green');
  expect(document.documentElement.dataset.glass).toBe('liquid');
  expect(document.documentElement.style.getPropertyValue('--glass-panel-mid')).not.toBe('');
 }finally{stop();stopSync();}
});

it('restores all 22 color/material combinations before paint and persists their original IDs',()=>{
 const storage=memoryStringStorage(),store=createSettingsStore({storage}),stop=startAppearance(store);
 try{
  const colors=['green','blue','indigo','purple','rose','coral','amber','olive','slate','white','black'];
  expect(APPEARANCE_PALETTES.map(p=>p.id)).toEqual([...colors,...colors.map(id=>'classic-'+id)]);
  for(const p of APPEARANCE_PALETTES){
   store.getState().update({appearanceColor:p.id});
   expect(createSettingsStore({storage}).getState().appearanceColor).toBe(p.id);
   localStorage.setItem(SETTINGS_KEY,storage.getItem(SETTINGS_KEY)!);
   applyAppearance('green');new Function(appearanceBootstrap())();
   expect(document.documentElement.dataset.appearance).toBe(p.id);
   expect(document.documentElement.dataset.glass).toBe(p.glass);
   expect(document.documentElement.style.colorScheme).toBe(p.mode);
   if(p.glass)expect(document.documentElement.style.getPropertyValue('--glass-far-end')).not.toBe('');
  }
 }finally{stop();}
});

it('maps retired glass choices to green without losing network preferences and tolerates broken storage',()=>{
 for(const id of ['prism-glass','liquid-glass']){
  const storage=memoryStringStorage();
  storage.setItem(SETTINGS_KEY,JSON.stringify({appearanceColor:id,network:'mainnet',autoLockMinutes:7}));
  const store=createSettingsStore({storage});
  expect(store.getState().appearanceColor).toBe('green');
  expect(store.getState().network).toBe('mainnet');
  expect(store.getState().autoLockMinutes).toBe(7);
  localStorage.setItem(SETTINGS_KEY,storage.getItem(SETTINGS_KEY)!);
  new Function(appearanceBootstrap())();
  expect(document.documentElement.dataset.appearance).toBe('green');
  expect(document.documentElement.dataset.glass).toBe('liquid');
 }
 localStorage.setItem(SETTINGS_KEY,'{broken');new Function(appearanceBootstrap())();
 expect(document.documentElement.dataset.appearance).toBe('green');
 expect(appearanceColor('<script>')).toBe('green');
});

const luminance=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i]!,0);
const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
const composite=(front:string,back:string,alpha=front.length===9?parseInt(front.slice(7,9),16)/255:1)=>'#'+[1,3,5].map(i=>Math.round(parseInt(front.slice(i,i+2),16)*alpha+parseInt(back.slice(i,i+2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('');

it('keeps text readable through tinted glass, including neutral White and smoked Black',()=>{
 for(const p of APPEARANCE_PALETTES.filter(p=>p.glass)){
  const v=p.variables,back=composite(v['--glass-wave-shade']!,v['--glass-far-end']!,.24);
  for(const surface of ['--surface','--surface-2','--accent-soft','--glass-panel-start','--glass-panel-mid','--glass-panel-end','--glass-control']){
   const fill=composite(v[surface]!,back);
   for(const ink of ['--text','--muted','--glass-link'])expect(contrast(v[ink]!,fill),p.id+' '+ink+' on '+surface).toBeGreaterThanOrEqual(4.5);
  }
  for(const fill of ['--accent','--palette-accent-start','--palette-accent-end'])expect(contrast(v['--accent-text']!,v[fill]!),p.id+' button').toBeGreaterThanOrEqual(4.5);
 }
 for(const id of ['white','black']){
  const v=APPEARANCE_PALETTES.find(p=>p.id===id)!.variables;
  for(const key of ['--glass-far-start','--glass-far-middle','--glass-far-end','--glass-wave-light']){
   const hex=v[key]!,channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
   expect(Math.max(...channels)-Math.min(...channels),id+' neutral backdrop').toBeLessThan(35);
  }
 }
});
