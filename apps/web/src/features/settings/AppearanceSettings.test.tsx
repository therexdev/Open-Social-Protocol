import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it} from 'vitest';
import {AppearanceSettings} from './AppearanceSettings';
import {useSettings,defaultSettings} from '../../stores/settings';
import {applyAppearance,startAppearance} from '../../theme/appearance';
import {GlassBackdrop} from '../../theme/GlassBackdrop';

afterEach(()=>{useSettings.setState(defaultSettings());applyAppearance('green');localStorage.clear();});

it('offers the original colors in both glass and classic materials and keeps the glass background mounted through light/dark changes',async()=>{
 useSettings.setState({...defaultSettings(),appearanceColor:'rose'});
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host),stop=startAppearance(useSettings);
 try{
  await act(async()=>root.render(<><AppearanceSettings/><GlassBackdrop/></>));
  expect(host.querySelector('h2')?.textContent).toBe('Themes');
  expect(host.querySelectorAll('input[type=radio]')).toHaveLength(22);
  expect(host.querySelectorAll('.appearance-theme-preview')).toHaveLength(22);
  expect(host.querySelector<HTMLInputElement>('input[value=rose]')?.checked).toBe(true);
  expect(host.textContent).not.toContain('Prism Glass');
  const backdrop=host.querySelector('.glass-backdrop');
  expect(backdrop?.getAttribute('aria-hidden')).toBe('true');
  for(const id of ['white','black','blue','green'] as const){
   await act(async()=>host.querySelector<HTMLInputElement>('input[value="'+id+'"]')!.click());
   expect(useSettings.getState().appearanceColor).toBe(id);
   expect(document.documentElement.dataset.appearance).toBe(id);
   expect(document.documentElement.dataset.glass).toBe('liquid');
   expect(document.documentElement.style.colorScheme).toBe(id==='black'?'dark':'light');
   expect(host.querySelector('.glass-backdrop')).toBe(backdrop);
  }
 }finally{await act(async()=>root.unmount());stop();host.remove();}
});
