import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {startAppearance} from '../src/theme/appearance';
import {useSettings} from '../src/stores/settings';
import '../src/theme/appearance.css';
import {ImagesPanel} from '../src/features/kai/ImagesPanel';
import {MobileSettings} from '../src/features/settings/MobileSettings';
import {ChatContext} from '../src/features/chat/ChatProvider';
import {ServicesProvider} from '../src/api/services';
import {useLinkPreview,LinkPreview} from '../src/features/links/LinkPreview';
import '../src/styles.css';import '../src/glass.css';import '../src/features/kai/kai.css';
if(location.hostname!=='127.0.0.1')throw Error('This synthetic fixture must run locally.');
startAppearance(useSettings);
function Links(){const [text,setText]=useState(''),[media,setMedia]=useState(false),link=useLinkPreview(text,media);return <section className="card"><h2>Link preview</h2><textarea aria-label="Post text" value={text} onChange={e=>setText(e.target.value)}/><label><input type="checkbox" checked={media} onChange={e=>setMedia(e.target.checked)}/>Media attached</label>{link.preview&&<LinkPreview value={link.preview} onClose={link.dismiss}/>}<output>{link.loading?'Loading preview…':link.stored===null?'Preview dismissed':'Ready'}</output></section>;}
const service={me:{account:'fixture-account'},api:async()=>({available:true,publicKey:'fixture',enabled:false})};
const factory=(resolved:any)=>({resolved:{...resolved,indexerUrl:location.origin},indexer:{configured:false}} as any);
const mode=new URLSearchParams(location.search).get('mode');
createRoot(document.getElementById('root')!).render(<BrowserRouter><ServicesProvider factory={factory}><ChatContext.Provider value={{service,snapshot:{ready:true}} as any}><main style={{maxWidth:880,margin:'20px auto',padding:16}}>{mode==='links'?<Links/>:mode==='mobile'?<MobileSettings/>:<ImagesPanel linked={false}/>}</main></ChatContext.Provider></ServicesProvider></BrowserRouter>);
