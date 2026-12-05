import type {Plugin} from 'vite';
import {APPEARANCE_PALETTES} from './src/theme/palettes.ts';
import {SETTINGS_KEY} from './src/stores/settingsKey.ts';

/** Runs in the head, before the app/downloaded chunks can flash the wrong theme. */
export function appearanceBootstrap(){return `(()=>{const palettes=${JSON.stringify(APPEARANCE_PALETTES)};let saved;try{saved=JSON.parse(localStorage.getItem(${JSON.stringify(SETTINGS_KEY)})||'null')?.appearanceColor;}catch{}const p=palettes.find(p=>p.id===saved)||palettes[0],r=document.documentElement;r.dataset.appearance=p.id;r.style.colorScheme=p.mode;if(p.glass)r.dataset.glass=p.glass;else delete r.dataset.glass;for(const [k,v]of Object.entries(p.variables))r.style.setProperty(k,v);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',p.background);document.querySelector('meta[name="color-scheme"]')?.setAttribute('content',p.mode);})();`;}
export function appearanceBuild():Plugin{return {name:'osp-appearance',transformIndexHtml:{order:'pre',handler:()=>[{tag:'script',attrs:{id:'osp-appearance-init'},children:appearanceBootstrap(),injectTo:'head'}]}};}
