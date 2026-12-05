import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it} from 'vitest';
import {AppearanceSettings} from './AppearanceSettings';
import {useSettings,defaultSettings} from '../../stores/settings';
import {applyAppearance,startAppearance} from '../../theme/appearance';
import {GlassBackdrop} from '../../theme/GlassBackdrop';

afterEach(()=>{useSettings.setState(defaultSettings());applyAppearance('green');localStorage.clear();});

it('offers thirteen Themes, preserves an existing choice, and mounts motion only for glass',async()=>{
  useSettings.setState({...defaultSettings(),appearanceColor:'rose'});
  const host=document.createElement('div');document.body.append(host);
  const root=createRoot(host),stop=startAppearance(useSettings);
  try{
    await act(async()=>root.render(<><AppearanceSettings/><GlassBackdrop/></>));
    expect(host.querySelector('h2')?.textContent).toBe('Themes');
    expect(host.querySelectorAll('input[type=radio]')).toHaveLength(13);
    expect(host.querySelector<HTMLInputElement>('input[value=rose]')?.checked).toBe(true);
    expect(host.querySelector('.glass-backdrop')).toBeNull();
    for(const id of ['prism-glass','liquid-glass'] as const){
      await act(async()=>host.querySelector<HTMLInputElement>(`input[value="${id}"]`)!.click());
      expect(useSettings.getState().appearanceColor).toBe(id);
      expect(host.querySelectorAll('.glass-backdrop')).toHaveLength(1);
      expect(host.querySelector('.glass-backdrop')?.getAttribute('aria-hidden')).toBe('true');
    }
    await act(async()=>host.querySelector<HTMLInputElement>('input[value=black]')!.click());
    expect(document.documentElement.dataset.glass).toBeUndefined();
    expect(host.querySelector('.glass-backdrop')).toBeNull();
    expect(document.documentElement.style.colorScheme).toBe('dark');
  }finally{await act(async()=>root.unmount());stop();host.remove();}
});
