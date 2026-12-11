// Friends' kittens in a shared study room, seated on the same bench as your own cat.
// club.mts sends the room's members in a 'study-room-friends' event; app.mts calls render() each second.
// Each kitten follows its owner's timer (or the host's, when the room follows the host): it studies while
// that timer runs a focus session, naps on breaks, and shows the countdown under its name.
import {companionFrame,normalizeStyle,paintSprite,type CatStyle} from './companions.mjs';
import {formatTime,remaining,studyActivity} from './core.mjs';
import {sharedTimerState,type SharedTimerState} from './shared-room.mjs';
import {$} from './dom.mjs';

export type RoomMode = 'own' | 'host';
export interface RoomMember extends CatStyle {seat: string; name: string; host: boolean; you: boolean; away: boolean; timer: SharedTimerState | null}
export interface RoomPresence {name: string; mode: RoomMode; members: RoomMember[]}
interface Seat {member: RoomMember; root: HTMLElement; sprite: HTMLElement; name: HTMLElement; tag: HTMLElement; clock: HTMLElement}

// The room payload comes from the server, so every field is checked before it reaches the page.
// Each member's timer is moved onto this device's clock when the payload arrives.
export function roomMembers(value: unknown,receivedAt=Date.now()): RoomMember[] {
 const room=value as any,list=Array.isArray(room?.members)?room.members:[];
 return list.slice(0,6).flatMap((m: any)=>typeof m?.seat==='string'&&/^[a-f0-9]{1,32}$/.test(m.seat)?[{
  ...normalizeStyle(m),seat:m.seat,name:(typeof m.name==='string'?m.name.trim().slice(0,24):'')||'Kitten',host:m.host===true,you:m.you===true,away:m.away===true,
  timer:sharedTimerState({timer:m.timer,serverNow:room.serverNow},receivedAt)}]:[]);
}
// Where a member's timer stands right now.
function timerNow(timer: SharedTimerState | null, now=Date.now()){
 if(!timer)return null;
 const seconds=timer.running&&timer.deadline!==null?remaining(timer.deadline,now):timer.seconds;
 return {phase:timer.phase,seconds,running:timer.running&&seconds>0,focusSeconds:(timer.durations?.focus??25)*60};
}

export function installRoomFriends(){
 const panel=$('.companion-panel'),stage=document.createElement('div'),main=document.createElement('div');
 const left=document.createElement('div'),right=document.createElement('div');
 stage.className='cat-stage';main.className='cat-stage-main';
 left.className='room-friends room-friends-left';right.className='room-friends room-friends-right';
 $('#cat').before(stage);main.append($('#cat'),$('.cat-shadow'));stage.append(left,main,right);
 const top=$('.companion-top'),label=[...top.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent!.trim())||top.appendChild(document.createTextNode(''));
 const soloLabel=label.textContent;
 const seats=new Map<string,Seat>();
 let friends: RoomMember[]=[],mode: RoomMode='own';

 function seat(member: RoomMember): Seat{
  const root=document.createElement('div'),sprite=document.createElement('span'),caption=document.createElement('span'),name=document.createElement('strong'),tag=document.createElement('small'),clock=document.createElement('span');
  root.className='friend-cat';root.setAttribute('role','img');
  sprite.className='friend-sprite';caption.className='friend-name';caption.setAttribute('aria-hidden','true');clock.className='friend-clock';clock.setAttribute('aria-hidden','true');
  caption.append(name,tag);root.append(sprite,caption,clock);
  return {member,root,sprite,name,tag,clock};
 }
 return {
  update(value: RoomPresence | null){
   friends=value?value.members.filter(m=>!m.you):[];mode=value?.mode==='host'?'host':'own';
   panel.classList.toggle('in-room',!!value);panel.classList.toggle('has-friends',friends.length>0);
   const here=friends.filter(f=>!f.away).length+1;
   label.textContent=!value?soloLabel:friends.length?` STUDYING TOGETHER · ${here} AT THE DESK`:' YOUR STUDY ROOM · INVITE A FRIEND';
   for(const [key,s] of seats)if(!friends.some(f=>f.seat===key)){s.root.remove();seats.delete(key);}
   // Friends take turns sitting right, then left, nearest to your cat first.
   friends.forEach((member,index)=>{
    const s=seats.get(member.seat)||seat(member);s.member=member;seats.set(member.seat,s);
    const side=index%2?left:right;if(s.root.parentElement!==side||[...side.children].indexOf(s.root)!==Math.floor(index/2))side.insertBefore(s.root,side.children[Math.floor(index/2)]||null);
    s.root.classList.toggle('away',member.away);s.sprite.style.animationDelay=`-${(index+1)*.7}s`;
    s.name.textContent=member.name;s.tag.textContent=member.away?'away':member.host&&mode==='host'?'host':'';s.tag.hidden=!s.tag.textContent;
   });
  },
  // Called from renderCat every second.
  render(){
   const now=Date.now();
   friends.forEach((member,index)=>{
    const s=seats.get(member.seat);if(!s)return;
    const t=timerNow(member.timer,now);
    const studying=!member.away&&t?.phase==='focus'&&t.running,resting=member.away||(!!t&&t.phase!=='focus');
    const elapsed=t?.phase==='focus'?t.focusSeconds-t.seconds:0;
    paintSprite(s.sprite,member.catId,companionFrame({catId:member.catId,outfit:member.outfit,studying,resting,activity:studyActivity(elapsed,index+1)}),studying);
    // Short enough to fit under the smallest kitten: ● focus, ☾ break, Ⅱ paused. The full words are in the tooltip.
    s.clock.textContent=member.away?'away':!t?'no timer':`${!t.running?'Ⅱ':t.phase==='focus'?'●':'☾'} ${formatTime(t.seconds)}`;
    s.clock.dataset.phase=member.away||!t?'':t.running?t.phase:'paused';
    const doing=member.away?'away from the desk':!t?'has not started a timer':`${!t.running?'paused':t.phase==='focus'?'focusing':'on a break'}, ${Math.floor(t.seconds/60)} minutes ${t.seconds%60} seconds left`;
    s.root.setAttribute('aria-label',`${member.name}${member.host&&mode==='host'?', the host’s kitten,':''} ${doing}`);s.root.title=`${member.name} · ${doing}`;
   });
  }
 };
}
