import {clubTemplate} from './club-template.mjs';
import {cleanRoom,addFocus} from './membership.mjs';
import {AmbienceMixer} from './club-audio.mjs';
import {CATS,OUTFITS,normalizeStyle,wardrobeFrame} from './companions.mjs';
import {SCENES} from './room-flow.mjs';
import {authErrorText,loginAndRefresh} from './sign-in-flow.mjs';
import {inviteCode,sharedTimerState} from './shared-room.mjs';
import {roomMembers} from './room-friends.mjs';
import {$,all} from './dom.mjs';
import {MIX_KINDS,type MixKind} from './club-audio.mjs';
import type {FirebaseSession} from './firebase-session.mjs';
import type {StudySnapshot} from './events.mjs';
import type {CatStyle,OutfitId} from './companions.mjs';
import type {Room,FocusRow} from './membership.mjs';
type Mix = Partial<Record<MixKind, number>>;
interface SavedRoom extends Room {id: string; style: CatStyle; mix: Mix}
interface ClubData {style: CatStyle; rooms: SavedRoom[]; history: FocusRow[]; goal: number; mix: Mix}
interface ClientConfig {accountsReady?: boolean; roomsReady?: boolean; firebaseConfig?: object}
interface Session {access_token?: string; user: {email: string | null}}
interface Group {id: string; name: string; code: string; mode: 'own' | 'host'; isHost: boolean; members: {name: string; host?: boolean; you?: boolean; away?: boolean}[]; expiresAt?: string | number; timerRevision?: number}
class ApiError extends Error {status?: number; code?: string}
async function startClub(){
const releaseRequest=fetch('/api/study?action=config',{signal:AbortSignal.timeout(12000)}).then(async response=>{if(!response.ok)throw Error('Connection unavailable');return response.json();}).catch(()=>null);
const KEY='study-with-cat-club-v1';
let data: ClubData={style:{catId:'mochi',outfit:'none'},rooms:[],history:[],goal:120,mix:{}};
try {const old=JSON.parse(localStorage.getItem(KEY)||'null');if(old && typeof old==='object')data={...data,...old};} catch{}
data.rooms=Array.isArray(data.rooms)?data.rooms.filter(r=>cleanRoom(r)).slice(0,20):[];
data.history=Array.isArray(data.history)?data.history.filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r?.day)&&typeof r.subject==='string'&&Number.isFinite(r.seconds)&&r.seconds>=0).slice(-2000):[];
data.style=normalizeStyle(data.style);
let session: Session | null=null,config: ClientConfig={},activeTab='customize',snapshot={} as StudySnapshot,group: Group | null=null,pollTimer: ReturnType<typeof setTimeout> | undefined,syncing=false;
let roomReady=false,groupBusy=false,groupPolling=false,groupFailures=0,groupRevision=-1,pendingRoom=false;
let configLoaded=false,authClient: FirebaseSession | null=null,authLoading=false;
function report(stage: string,error: any){const code=/^auth\/[a-z-]{1,60}$/.test(error?.code||'')?error.code:/^[A-Z_]{1,50}$/.test(error?.code||'')?error.code:error?.status?`HTTP_${error.status}`:'NETWORK';fetch('/api/study?action=client-error',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,code})}).catch(()=>{});}

const mixer=new AmbienceMixer();
document.body.insertAdjacentHTML('beforeend',clubTemplate);
const link=document.createElement('link');link.rel='stylesheet';link.href='club.css';document.head.append(link);
const flowLink=document.createElement('link');flowLink.rel='stylesheet';flowLink.href='club-flow.css';document.head.append(flowLink);
const open=document.createElement('button');open.className='club-button';open.textContent='My desk';open.id='club-open';$('nav').prepend(open);
const subject=document.createElement('label');subject.className='club-subject';subject.innerHTML='Subject <input id="study-subject" maxlength="40" placeholder="What are we studying?" aria-label="Study subject">';$('#task-form').before(subject);
function placeButton(parent: HTMLElement,text: string,tool: string,className='context-tool-button'){const button=document.createElement('button');button.className=className;button.textContent=text;button.dataset.clubTab=tool;parent.append(button);return button;}
placeButton($('.cat-info'),'Change cat & outfit','customize','cat-wardrobe-open');
placeButton($('.sound-card .music-bottom'),'Mix layers ↗','mixer');$('.sound-card .music-bottom > span')?.remove();
placeButton($('.room-card'),'♡ Save this space','rooms','save-space-open');
placeButton($('.footer-stats'),'My journal ↗','reports');
placeButton($('.timer-panel'),'Study with friends ↗','together','study-together-open');
const message=(text: string)=>{$('#club-status').textContent=text;const shown=$('dialog[open]');const target=shown?.querySelector('[data-flow-status]');if(target)target.textContent=text;window.dispatchEvent(new CustomEvent('study-notice',{detail:text}));};
function openDialog(dialog: HTMLDialogElement){all<HTMLDialogElement>('dialog[open]').forEach(d=>d.close());dialog.showModal();}
function showTool(tool: string,preserveDraft=false){activeTab=tool;updateAccess();if(tool==='customize'){if(!preserveDraft){$<HTMLInputElement>('#club-cat-id').value=data.style.catId;$<HTMLInputElement>('#club-outfit').value=data.style.outfit;}updateWardrobe();}openDialog($<HTMLDialogElement>(`#club-${tool}-dialog`));if(tool==='together')restoreGroup();}
function persist(){try{localStorage.setItem(KEY,JSON.stringify(data));}catch{message('This browser could not save your cat club. Please keep this tab open.');}}
// Outfit art that cannot load (a wardrobe sheet that is not in assets/ yet) is hidden rather than shown as a blank tile or a blank cat.
const missingArt=new Set<string>(),checkedArt=new Set<string>();
function checkArt(asset: string){if(checkedArt.has(asset))return;checkedArt.add(asset);const image=new Image();image.onerror=()=>{missingArt.add(asset);updateWardrobe();styleCat();};image.src=`assets/${asset}`;}
function styleCat(){let style: CatStyle=normalizeStyle(data.style);const asset=wardrobeFrame(style).asset;checkArt(asset);if(missingArt.has(asset))style={...style,outfit:'none'};window.dispatchEvent(new CustomEvent('cat-style-change',{detail:style}));}
function updateAccess(){
 $('#club-lock').textContent=session?`Signed in as ${session.user.email||'your Google account'}. Every kitten, outfit and tool here is free.`:'Every kitten, outfit and tool here is free. Sign in to back up your setup to your account.';
 $('#club-account').textContent=session?'My account':'Sign in / Sign up';
 $('#club-group-access').textContent=!configLoaded?'Connecting…':!config.roomsReady?'Shared study rooms are coming soon. Your own timer works as usual.':!roomReady?'Connecting your account…':!session?'Sign in first. Shared rooms are free for everyone with an account.':'You’re signed in. A room holds you and up to five friends.';
 $('#club-group-account').textContent=session?'My account':'Sign in / Sign up';roomControls();
 styleCat();renderRooms();renderJournal();updateWardrobe();
}
open.addEventListener('click',()=>openDialog($<HTMLDialogElement>('#club-workspace')));
all('[data-club-tab]').forEach(b=>b.addEventListener('click',()=>showTool(b.dataset.clubTab!)));
all('.club-dialog [data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog')!.close()));
$('#club-style-save').addEventListener('click',()=>{const next=normalizeStyle({catId:$<HTMLInputElement>('#club-cat-id').value,outfit:$<HTMLInputElement>('#club-outfit').value});data.style=next;persist();styleCat();$<HTMLDialogElement>('#club-customize-dialog').close();window.dispatchEvent(new CustomEvent('cat-reaction',{detail:{event:'encourage'}}));message(`${CATS[data.style.catId].name} is ready to study with you.`);});
$<HTMLInputElement>('#club-cat-id').value=data.style.catId;$<HTMLInputElement>('#club-outfit').value=data.style.outfit;
function updateWardrobe(){
 const style=normalizeStyle({catId:$<HTMLInputElement>('#club-cat-id').value,outfit:$<HTMLInputElement>('#club-outfit').value}),cat=CATS[style.catId];
 const artMissing=(outfit: OutfitId)=>{const asset=wardrobeFrame({catId:style.catId,outfit}).asset;checkArt(asset);return missingArt.has(asset);};
 if(artMissing(style.outfit)){style.outfit='none';$<HTMLInputElement>('#club-outfit').value='none';}
 const selected=style.outfit;
 const paint=(element: HTMLElement,outfit: OutfitId)=>{const sprite=wardrobeFrame({catId:style.catId,outfit});element.dataset.outfit=outfit;element.style.backgroundImage=`url('assets/${sprite.asset}')`;element.style.backgroundPosition=`${sprite.frame%3*50}% ${Math.floor(sprite.frame/3)*100}%`;};
 paint($('#wardrobe-preview'),selected);$('#wardrobe-preview').setAttribute('aria-label',`${cat.name} · ${OUTFITS[selected].name}`);$('#wardrobe-caption').textContent=`${cat.name} · ${cat.description}`;
 all('[data-cat-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.catChoice===style.catId)));
 all('[data-outfit-choice]').forEach(b=>{b.style.display=artMissing(b.dataset.outfitChoice as OutfitId)?'none':'';b.setAttribute('aria-pressed',String(b.dataset.outfitChoice===selected));paint(b.querySelector<HTMLElement>('.outfit-photo')!,b.dataset.outfitChoice as OutfitId);});
}
all('[data-cat-choice]').forEach(b=>b.addEventListener('click',()=>{$<HTMLInputElement>('#club-cat-id').value=b.dataset.catChoice!;updateWardrobe();}));all('[data-outfit-choice]').forEach(b=>b.addEventListener('click',()=>{$<HTMLInputElement>('#club-outfit').value=b.dataset.outfitChoice!;updateWardrobe();}));
$('#club-rename').addEventListener('click',()=>{$<HTMLDialogElement>('#club-customize-dialog').close();$('#rename-open').click();});
updateWardrobe();
window.addEventListener('study-snapshot',e=>{snapshot=e.detail;});
const getSnapshot=()=>{window.dispatchEvent(new Event('study-snapshot-request'));return snapshot;};
$('#club-room-save').addEventListener('click',()=>{if(data.rooms.length>=20)return message('Your 20 room spots are full. Remove one before saving another.');const room=cleanRoom({...getSnapshot(),name:$<HTMLInputElement>('#club-room-name').value});if(!room)return message('Could not read the current room. Please try again.');data.rooms.push({...room,id:crypto.randomUUID(),style:{...data.style},mix:{...data.mix}});persist();renderRooms();message('Room saved on this device.');});
function renderRooms(){
 const list=$('#club-room-list');list.replaceChildren();
 if(!data.rooms.length){const empty=document.createElement('p');empty.className='spaces-empty';empty.textContent='Your favourite corners will live here. Settle into a room, then save it above.';list.append(empty);return;}
 for(const room of data.rooms){
  const item=document.createElement('article');item.className='saved-space-card';
  const image=document.createElement('img');image.src='assets/'+SCENES[room.room].file;image.alt=SCENES[room.room].detail;
  const info=document.createElement('div'),name=document.createElement('strong');name.textContent=room.name;
  const detail=document.createElement('small');detail.textContent=room.durations.focus+' minute focus · '+SCENES[room.room].name;
  const actions=document.createElement('div');actions.className='saved-space-actions';
  const load=document.createElement('button');load.className='club-text-link';load.textContent='Settle in ↗';load.addEventListener('click',async()=>{window.dispatchEvent(new CustomEvent('study-room-restore',{detail:room}));data.style=normalizeStyle(room.style);styleCat();data.mix=room.mix||{};await applyMix();persist();$<HTMLDialogElement>('#club-rooms-dialog').close();message('Your saved space is ready.');});
  const remove=document.createElement('button');remove.className='saved-space-remove';remove.textContent='×';remove.setAttribute('aria-label','Remove saved room '+room.name);remove.addEventListener('click',()=>{data.rooms=data.rooms.filter(r=>r.id!==room.id);persist();renderRooms();});
  actions.append(load,remove);info.append(name,detail,actions);item.append(image,info);list.append(item);
 }
}
const mixKind=(input: HTMLElement)=>input.dataset.mix as MixKind;
async function applyMix(){mixer.stop();for(const input of all<HTMLInputElement>('[data-mix]')){const volume=Math.max(0,Math.min(100,Number(data.mix[mixKind(input)])||0));input.value=String(volume);input.nextElementSibling!.textContent=`${volume}%`;await mixer.set(mixKind(input),volume);}}
all<HTMLInputElement>('[data-mix]').forEach(input=>input.addEventListener('input',async()=>{data.mix[mixKind(input)]=Number(input.value);input.nextElementSibling!.textContent=`${input.value}%`;try{await mixer.set(mixKind(input),Number(input.value));persist();}catch{message('Your browser could not start the mixer. Try again after tapping the page.');}}));
$('#club-mix-stop').addEventListener('click',()=>{mixer.stop();data.mix={};all<HTMLInputElement>('[data-mix]').forEach(i=>{i.value='0';i.nextElementSibling!.textContent='0%';});persist();});
let historySave=0;window.addEventListener('study-focus',e=>{data.history=addFocus(data.history,e.detail);if(Date.now()-historySave>15000){persist();historySave=Date.now();if(activeTab==='reports')renderJournal();}});window.addEventListener('pagehide',persist);
$<HTMLInputElement>('#club-goal').value=String(data.goal);$('#club-goal-save').addEventListener('click',()=>{const value=Number($<HTMLInputElement>('#club-goal').value);if(!Number.isInteger(value)||value<5||value>720)return message('Choose a daily goal between 5 and 720 minutes.');data.goal=value;persist();renderJournal();});
function renderJournal(){const target=$('#club-journal');target.replaceChildren();const now=new Date(),today=now.toLocaleDateString('en-CA'),week: string[]=[];for(let i=6;i>=0;i--){const d=new Date(now);d.setDate(d.getDate()-i);week.push(d.toLocaleDateString('en-CA'));}const rows=data.history.filter(r=>week.includes(r.day)),total=rows.reduce((s,r)=>s+r.seconds,0);const heading=document.createElement('p');heading.className='club-stat';heading.textContent=`${Math.floor(total/60)} min this week`;const progress=document.createElement('p');const mins=Math.floor(rows.filter(r=>r.day===today).reduce((s,r)=>s+r.seconds,0)/60);progress.textContent=`Today: ${mins} / ${data.goal} minutes · ${Math.min(100,Math.round(mins/data.goal*100))}% of your goal`;const list=document.createElement('ul');list.className='club-bars';const subjects: Record<string, number>={};for(const row of rows)subjects[row.subject]=(subjects[row.subject]||0)+row.seconds;for(const [name,seconds]of Object.entries(subjects)){const li=document.createElement('li');li.textContent=`${name} · ${Math.floor(seconds/60)} min`;const bar=document.createElement('span');bar.className='club-bar';bar.style.width=`${Math.max(1,seconds/Math.max(total,1)*100)}%`;li.append(bar);list.append(li);}if(!rows.length){const li=document.createElement('li');li.textContent='Start a focus session to write the first line of your journal.';list.append(li);}target.append(heading,progress,list);}
$('#club-export').addEventListener('click',()=>{const cell=(v: unknown)=>`"${String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')}"`;const csv='Date,Subject,Minutes\r\n'+data.history.map(r=>[r.day,r.subject,(r.seconds/60).toFixed(2)].map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='study-with-meow-journal.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
// Server responses are untrusted JSON; callers check the fields they use.
async function api(action: string,body?: object): Promise<any>{
 if(action!=='config')await refreshSession();
 let response;try{response=await fetch(`/api/study?action=${encodeURIComponent(action)}`,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(session?{Authorization:`Bearer ${session.access_token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});}catch{throw Error('The connection took too long. Please try again.');}
 let value;try{value=await response.json();}catch{throw Error('The account service could not respond. Please try again.');}
 if(!response.ok)throw Object.assign(new ApiError(value.error||'That could not be completed. Please try again.'),{status:response.status,code:value.code});return value;
}
let clientPromise;
async function firebaseSession(){return clientPromise||=import('./firebase-session.mjs').then(m=>m.createFirebaseSession(config.firebaseConfig as object)).catch(error=>{clientPromise=null;throw error;});}
async function prepareAuth(){
 if(authLoading)return;authLoading=true;const button=$<HTMLButtonElement>('#club-auth-submit');button.disabled=true;button.textContent='Preparing Google sign-in…';
 try{if(!config.accountsReady){config=await api('config');configLoaded=true;updateAccess();}if(!config.accountsReady)throw Error('Account connection unavailable');authClient=await firebaseSession();button.textContent='Continue with Google';$('#club-auth-status').textContent='';}
 catch(error){authClient=null;button.textContent='Retry sign-in connection';$('#club-auth-status').textContent='Sign-in could not load. Check your connection, then retry.';report('sign_in_failed',error);}
 finally{authLoading=false;button.disabled=false;}
}
async function refreshSession(){if(!config.accountsReady)return;const client=await firebaseSession();session=client.user?{access_token:await client.token(),user:{email:client.user.email}}:null;}
// Creates the account record on first sign-in.
async function refreshAccount(){if(!session)return;const value=await api('me');updateAccess();return value;}
function signIn(){openDialog($<HTMLDialogElement>('#club-auth'));updateAccess();if(!authClient)prepareAuth();}
function renderAccount(){$('#club-member-details').textContent=`Signed in as ${session?.user.email||'your Google account'}. Use Back up my setup on your desk to save your kitten, rooms and journal to this account.`;}
async function showAccount(){
 try{await refreshSession();if(!session)return signIn();openDialog($<HTMLDialogElement>('#club-manage'));renderAccount();$('#club-manage-status').textContent='';}
 catch(error){if(session){openDialog($<HTMLDialogElement>('#club-manage'));renderAccount();$('#club-manage-status').textContent='You’re signed in, but your account could not refresh. Please try again.';}else signIn();report('account_refresh_failed',error);}
}
$('#club-account').addEventListener('click',showAccount);
$<HTMLButtonElement>('#club-auth-submit').addEventListener('click',async()=>{
 if(!authClient)return prepareAuth();const button=$<HTMLButtonElement>('#club-auth-submit');button.disabled=true;$('#club-auth-status').textContent='Complete sign-in in the Google window…';
 try{
  const result=await loginAndRefresh(authClient,{refreshSession,refreshAccount});$<HTMLDialogElement>('#club-auth').close();roomReady=true;updateAccess();
  if(result.accountError)report('account_refresh_failed',result.accountError);
  message('You’re signed in.');if(pendingRoom){pendingRoom=false;showTool('together');}
 }catch(error){$('#club-auth-status').textContent=authErrorText(error);report('sign_in_failed',error);}
 finally{button.disabled=false;}
});
$('#club-signout').addEventListener('click',async()=>{try{await(await firebaseSession()).signOut();}catch{return message('Sign-out could not finish. Please try again.');}session=null;mixer.stop();clearTimeout(pollTimer);renderGroup(null);$<HTMLDialogElement>('#club-manage').close();updateAccess();message('Signed out. This device’s study data is still here.');});
$('#club-sync').addEventListener('click',async()=>{if(!session)return signIn();if(syncing)return;syncing=true;try{await api('state',{data});message('Your cat club setup and journal are backed up to your account.');}catch(e){message(e.message);}finally{syncing=false;}});
const restore=document.createElement('button');restore.className='club-secondary';restore.textContent='Restore account backup';$('#club-sync').after(restore);restore.addEventListener('click',async()=>{if(!session)return signIn();try{const value=await api('state');if(!value.data)return message('No account backup yet. Save this device’s setup first.');if(!confirm('Replace this device’s cat club setup and journal with your account backup?'))return;data=value.data;data.style=normalizeStyle(data.style);persist();$<HTMLInputElement>('#club-cat-id').value=data.style.catId;$<HTMLInputElement>('#club-outfit').value=data.style.outfit;$<HTMLInputElement>('#club-goal').value=String(data.goal);updateAccess();message('Your account backup is restored.');}catch(e){message(e.message);}});
function groupStatus(text: string){$('#club-group-status').textContent=text;}
function roomControls(){for(const id of ['create','join','reconnect','leave','publish'])$<HTMLButtonElement>('#club-group-'+id).disabled=groupBusy||!roomReady||!config.roomsReady;}
// A hidden tab keeps polling every 30 seconds, so friends still see your kitten at the desk while you study in another tab.
function scheduleRoomPoll(){clearTimeout(pollTimer);if(group)pollTimer=setTimeout(pollRoom,groupFailures?Math.min(30000,5000*2**groupFailures):document.hidden?30000:5000);}
function renderGroup(value: Group | null,restoreTimer=false){
 if(value)value.mode=value.mode==='host'?'host':'own';
 const changed=group?.id!==value?.id,wasFollowing=following();group=value;if(changed)groupRevision=-1;
 // Back on your own timer after following the host: tell the room where your countdown is now.
 if(value&&!changed&&wasFollowing&&!following())setTimeout(()=>publishRoomTimer(true),0);
 window.dispatchEvent(new CustomEvent('study-shared-active',{detail:!!value}));window.dispatchEvent(new CustomEvent('study-shared-mode',{detail:following()}));
 window.dispatchEvent(new CustomEvent('study-room-friends',{detail:value?{name:value.name,mode:value.mode,members:roomMembers(value)}:null}));
 $('#club-group-setup').hidden=!!value;$('#club-group-active').hidden=!value;
 if(!value){clearTimeout(pollTimer);groupRevision=-1;return;}
 $('#club-group-title').textContent=value.name;$('#club-group-members').textContent=`${value.members.length}/6 · `+value.members.map(m=>m.name+(m.you?' (you)':m.host?' (host)':'')+(m.away?' · away':'')).join(' · ');
 $<HTMLInputElement>('#club-group-code').value=location.origin+'/#room='+value.code;
 $('#club-group-role').textContent=value.mode==='host'?value.isHost?'Everyone follows your timer. Start, pause, or change the rhythm and your friends follow.':'Your host is leading one shared timer. Your tasks, cat, music, and scenery stay your own.':'Everyone runs their own timer. Your friends’ kittens show their countdowns beside yours.';
 const follow=$<HTMLInputElement>('#club-group-follow');follow.checked=value.mode==='host';$('#club-group-follow-row').hidden=!value.isHost;
 $('#club-group-expiry').textContent=value.expiresAt?'Room ends '+new Date(value.expiresAt).toLocaleString()+'. Keep this link private.':'Keep this link private.';
 $('#club-group-publish').hidden=!(value.isHost&&value.mode==='host');$('#club-group-leave').textContent=value.isHost?'End room for everyone':'Leave room';
 // Only a room that follows the host moves this page's timer; in 'own' mode your timer is never overwritten.
 if(value.mode==='host'&&(restoreTimer||!value.isHost)&&(restoreTimer||Number(value.timerRevision)>groupRevision)){
  const state=sharedTimerState(value);if(state)window.dispatchEvent(new CustomEvent('study-shared-timer',{detail:state}));
 }
 groupRevision=Math.max(groupRevision,value.timerRevision||0);groupFailures=0;scheduleRoomPoll();
}
async function pollRoom(){
 if(!group||groupBusy||groupPolling)return scheduleRoomPoll();const id=group.id;groupPolling=true;
 try{const value=await api('group',{id,operation:'read',...myKitten()});if(group?.id!==id)return;renderGroup(value);groupStatus('Connected · timer and members update automatically.');}
 catch(error){if(group?.id!==id)return;if([403,404].includes(error.status)){renderGroup(null);groupStatus(error.status===404?'This room ended or expired. You can create or join another.':error.message);}else{groupFailures++;groupStatus(error.status===401?'Sign in again, then reconnect to your room.':'Connection interrupted. Retrying automatically; your room is kept.');if(error.status===401)clearTimeout(pollTimer);else scheduleRoomPoll();}}
 finally{groupPolling=false;}
}
async function restoreGroup(){
 if(!roomReady||groupBusy||!session||!config.roomsReady)return;groupBusy=true;roomControls();groupStatus('Reconnecting to your study room…');
 try{const value=await api('group',{operation:'current'});renderGroup(value,true);groupStatus(value?'Reconnected. Your study room and timer are ready.':'No active room yet. Create one or paste a friend’s invitation.');if(value&&myTimerStale(value))publishRoomTimer(true);}
 catch(error){groupStatus('Could not reconnect. '+error.message);if(group)scheduleRoomPoll();else renderGroup(null);}
 finally{groupBusy=false;roomControls();}
}
// A guest in a room that follows the host: their own timer controls are locked.
function following(){return !!group&&group.mode==='host'&&!group.isHost;}
// Whether the timer the room has for you is out of date, such as after a refresh or time offline.
function myTimerStale(value: Group){
 if(value.mode==='host'&&!value.isHost)return false;
 const mine=roomMembers(value).find(m=>m.you)?.timer,s=getSnapshot();
 if(!mine)return true;
 const left=s.deadline?Math.max(0,Math.ceil((s.deadline-Date.now())/1000)):s.seconds,theirs=mine.deadline!==null?Math.max(0,Math.ceil((mine.deadline-Date.now())/1000)):mine.seconds;
 return mine.phase!==s.phase||mine.running!==!!s.deadline||Math.abs(theirs-left)>3;
}
// What friends see of you in a room: your kitten's name and look.
function myKitten(){return {nameTag:getSnapshot().kittenName,cat:normalizeStyle(data.style)};}
async function startGroup(operation: 'create' | 'join'){
 if(groupBusy)return;
 if(!session){pendingRoom=true;signIn();return;}
 if(!config.roomsReady)return groupStatus('Shared study rooms are coming soon.');
 const code=operation==='join'?inviteCode($<HTMLInputElement>('#club-invite-code').value):null;
 if(operation==='join'&&!code)return groupStatus('Paste a complete invite link or its 32-character code.');
 groupBusy=true;roomControls();groupStatus(operation==='create'?'Making your study room…':'Joining your friends…');
 try{
  const existing=await api('group',{operation:'current'});
  if(existing&&(operation==='create'||existing.code!==code)){renderGroup(existing,true);groupStatus('Your existing room is restored. Leave it before joining a different room.');return;}
  const value=await api('group',{operation,name:$<HTMLInputElement>('#club-group-name').value.trim()||'Our study desk',code,...myKitten()});renderGroup(value,operation==='join');pendingRoom=false;try{sessionStorage.removeItem('swc-room-invite');}catch{}
  if(myTimerStale(value))await publishRoomTimer(true);
  groupStatus(operation==='create'?'Room ready. Copy the invite link and send it to your friends.':value.mode==='host'?'You’re in. Your timer follows the host.':'You’re in. Your timer is your own, and your friends can see it.');
 }catch(error){groupStatus(error.message);}
 finally{groupBusy=false;roomControls();}
}
let publishingTimer=false,timerQueued=false;
// Shares this page's timer with the room: your own timer, or the room's when you're the host it follows.
async function publishRoomTimer(quiet=false){
 if(!group||following())return;if(publishingTimer){timerQueued=true;return;}publishingTimer=true;const id=group.id;
 try{do{timerQueued=false;const s=getSnapshot(),timer={phase:s.phase,seconds:s.deadline?Math.max(0,Math.ceil((s.deadline-Date.now())/1000)):s.seconds,running:!!s.deadline,durations:s.durations};const value=await api('group',{operation:'timer',id,timer});if(group?.id!==id)return;renderGroup(value);if(!quiet&&value.mode==='host')groupStatus('Timer shared. Friends follow your start, pause, and break changes.');}while(timerQueued&&group?.id===id);}
 catch(error){groupStatus(error.code==='FOLLOWING_HOST'?'Your host is leading the timer right now.':'Your timer could not reach the room. It will try again when you start or pause. '+error.message);return false;}
 finally{publishingTimer=false;}
}
$('#club-group-account').addEventListener('click',()=>{pendingRoom=true;showAccount();});
$('#club-group-create').addEventListener('click',()=>startGroup('create'));
$('#club-group-join').addEventListener('click',()=>startGroup('join'));
$('#club-group-reconnect').addEventListener('click',restoreGroup);
$('#club-group-publish').addEventListener('click',()=>{if(!groupBusy)publishRoomTimer();});
for(const control of all('#start,#reset,[data-phase],#settings-form'))control.addEventListener(control.tagName==='FORM'?'submit':'click',()=>{if(group)setTimeout(publishRoomTimer,0);});
window.addEventListener('study-timer-change',()=>publishRoomTimer());
$<HTMLInputElement>('#club-group-follow').addEventListener('change',async event=>{
 const box=event.currentTarget as HTMLInputElement,mode=box.checked?'host':'own';if(!group?.isHost||groupBusy){box.checked=!box.checked;return;}
 const id=group.id;groupBusy=true;roomControls();box.disabled=true;
 try{
  if(mode==='host')await publishRoomTimer(true);
  const value=await api('group',{operation:'mode',id,mode});if(group?.id!==id)return;renderGroup(value);
  groupStatus(mode==='host'?'Everyone now follows your timer.':'Everyone is back on their own timer.');
 }catch(error){box.checked=!box.checked;groupStatus(error.message);}
 finally{groupBusy=false;box.disabled=false;roomControls();}
});
$('#club-group-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($<HTMLInputElement>('#club-group-code').value);groupStatus('Invite link copied. Share it with your friends.');}catch{groupStatus('Copy the private invite link from the field above.');$<HTMLInputElement>('#club-group-code').select();}});
$('#club-group-leave').addEventListener('click',async()=>{
 if(!group||groupBusy)return;if(group.isHost&&!confirm('End this study room for everyone? Friends will return to their own timers.'))return;
 const id=group.id;groupBusy=true;roomControls();
 try{await api('group',{operation:'leave',id});renderGroup(null);groupStatus('You’ve left the room. Your personal study desk is ready.');}
 catch(error){if(error.status===404){renderGroup(null);groupStatus('This room has already ended.');}else groupStatus(error.message);}
 finally{groupBusy=false;roomControls();}
});
function readRoomInvitation(){let code=inviteCode(location.href);try{code=code||inviteCode(sessionStorage.getItem('swc-room-invite'));if(code)sessionStorage.setItem('swc-room-invite',code);}catch{}if(!code)return;$<HTMLInputElement>('#club-invite-code').value=code;history.replaceState(null,'',location.pathname+location.search);pendingRoom=true;showTool('together');}
window.addEventListener('hashchange',readRoomInvitation);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&group)restoreGroup();});
window.addEventListener('online',()=>{if(group)restoreGroup();});

updateAccess();
config=await releaseRequest||{};configLoaded=true;updateAccess();
// Without accounts there is no room to wait for, so the timer is unlocked.
if(!config.accountsReady){renderGroup(null);return;}
await prepareAuth();
try{await refreshSession();updateAccess();}catch(error){report('account_refresh_failed',error);}
roomReady=true;updateAccess();
if(session&&config.roomsReady)await restoreGroup();else renderGroup(null);
readRoomInvitation();

}
startClub().catch(error=>console.error('Cat club could not load',error.name));

