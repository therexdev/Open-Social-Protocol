import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { PostView } from '../../api/indexer';
import { ShareMenu, postPermalink } from './ShareMenu';
let root:ReturnType<typeof createRoot>,box:HTMLDivElement;
afterEach(async()=>{await act(async()=>root?.unmount());box?.remove();vi.unstubAllGlobals();});
const id='a'.repeat(43),version='b'.repeat(43);
async function render(canQuote=true){box=document.createElement('div');document.body.append(box);root=createRoot(box);await act(async()=>root.render(<MemoryRouter><ShareMenu post={{postId:id,contentHash:version} as PostView} canQuote={canQuote}/></MemoryRouter>));await act(async()=>box.querySelector<HTMLButtonElement>('button')!.click());}
it('offers an attributed quote composer and copies the canonical website permalink from any client',async()=>{
 const writeText=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('navigator',{clipboard:{writeText}});
 await render();expect(document.querySelector('.share-dialog[role="dialog"][aria-modal="true"]')).not.toBeNull();const link=document.querySelector<HTMLAnchorElement>('.share-menu a')!;
 expect(link.getAttribute('href')).toBe(`/compose?quote=${id}&version=${version}`);
 await act(async()=>document.querySelector<HTMLButtonElement>('.share-menu button[aria-label="Copy Link"]')!.click());
 expect(writeText).toHaveBeenCalledWith(postPermalink(id));expect(box.textContent).toContain('Link copied');expect(document.querySelector('.share-menu')).toBeNull();
});
it('allows copying a private link but cannot make an attributed public quote of it',async()=>{
 await render(false);expect(document.querySelector('.share-menu a[href^="/compose"]')).toBeNull();expect(document.querySelector('.share-menu')?.textContent).toContain('Copy Link');
 await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(document.querySelector('.share-menu')).toBeNull();expect(document.activeElement).toBe(box.querySelector('button'));
});

it('closes its centered chooser with its own close button and restores focus',async()=>{
 await render();const dialog=document.querySelector<HTMLDialogElement>('.share-dialog')!;
 expect(dialog.hasAttribute('open')).toBe(true);
 await act(async()=>dialog.querySelector<HTMLButtonElement>('[aria-label="Close share options"]')!.click());
 expect(document.querySelector('.share-menu')).toBeNull();expect(document.activeElement).toBe(box.querySelector('button'));
});
it('keeps share choices in a modal rather than attaching coordinates to a post footer',async()=>{
 await render();const dialog=document.querySelector<HTMLDialogElement>('.share-dialog')!;
 expect(dialog.parentElement).toBe(document.body);expect(dialog.style.left).toBe('');expect(dialog.style.top).toBe('');
 expect(dialog.getAttribute('aria-modal')).toBe('true');
});

it('offers an X draft containing only the canonical post link and generic text',async()=>{
 await render(false);const link=document.querySelector<HTMLAnchorElement>('a[href^="https://x.com/intent/post"]')!;const url=new URL(link.href);
 expect(url.searchParams.get('url')).toBe(postPermalink(id));expect(url.searchParams.get('text')).toBe('Check out this post on OpenSocial');expect(link.rel).toBe('noopener noreferrer');
});
