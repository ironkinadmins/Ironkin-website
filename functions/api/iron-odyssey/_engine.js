import { challengeGoal,progressOf } from "./_goals.js";
import { DATA, REWARDS } from "./_data.js";
export class GameError extends Error { constructor(message,status=400){super(message);this.status=status;} }
const requireThat=(v,m,status)=>{if(!v)throw new GameError(m,status);};
const ids=["t1","t2","t3","t4"], mod=n=>((n%48)+48)%48;
const itemById=id=>DATA.items.find(i=>i.id===id);
const trim=(v,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
const integer=(v,min,max)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const uuid=()=>crypto.randomUUID();
export function randomInt(n){
  const range=4294967296, limit=range-range%n, a=new Uint32Array(1);
  do{crypto.getRandomValues(a);}while(a[0]>=limit);
  return a[0]%n;
}
const shuffled=(a,rng)=>{let out=[...a];for(let i=out.length-1;i>0;i--){let j=rng(i+1);[out[i],out[j]]=[out[j],out[i]];}return out;};
const newTeam=(id,i)=>({id,name:"Team "+(i+1),captain:"",position:0,shards:0,helms:0,shopSpent:0,helmSpent:0,inventory:{},used:{},uses:{},effects:{},challenge:null,prepUsed:0,prepLimit:1});
export function initialState(){
  return {status:"setup",round:0,order:[...ids],turnIndex:0,stage:"idle",teams:ids.map(newTeam),
    roster:[],excluded:[],config:{startDate:"",shops:[8,15,30,39],helm:24,serpentineExtra:3,retributionPool:25,allowDebt:false,countHelms:true,freezeKeepsChallenge:true,gambitCarriesProgress:true},
    prizePool:0,helm:24,publicRules:false,turn:null,pendingHostile:null,proofs:[],history:[],challengeHistory:[],result:null};
}
export function normalizeState(raw){return raw?.status?raw:initialState();}
export const teamOf=(s,id)=>s.teams.find(t=>s.roster.some(p=>p.discordId===String(id)&&p.teamId===t.id));
const current=s=>s.teams.find(t=>t.id===s.order[s.turnIndex]);
const getTeam=(s,id)=>{const t=s.teams.find(x=>x.id===id);requireThat(t,"Select a valid team.");return t;};
const debit=(s,t,n)=>{requireThat(t.shards>=n,"Not enough Crystal Shards.");t.shards-=n;};
const lose=(s,t,n)=>{let loss=s.config.allowDebt?n:Math.min(Math.max(0,t.shards),n);t.shards-=loss;return loss;};
const count=(obj,key)=>Number(obj[key]||0);
const bump=(obj,key,amount=1)=>{obj[key]=count(obj,key)+amount;};
const nowMs=ctx=>new Date(ctx.now).getTime();
export const roundTime=(s,round)=>Date.parse(s.config.startDate+"T13:00:00Z")+((round-1)*12*3600000);
function record(s,ctx,action,text,publicMessage="",detail={}){
  const entry={id:ctx.id,at:ctx.now,actor:ctx.actor,action,text,publicMessage,round:s.round,detail};
  s.history.push(entry);return entry;
}
function reason(a){const r=trim(a.reason,800);requireThat(r,"Enter a reason for the staff decision.");return r;}
function reconcile(s,roster){
  const old=new Map(s.roster.map(p=>[p.discordId,p]));
  const excluded=new Set((s.excluded||[]).map(p=>p.discordId));roster=roster.filter(p=>!excluded.has(String(p.discord_id)));
  s.roster=roster.map(p=>({discordId:String(p.discord_id),rsn:String(p.rsn),timezone:String(p.timezone),captainInterest:p.captain_interest===true,discordName:String(p.discord_name||""),teamId:old.get(String(p.discord_id))?.teamId||""}));
  for(const t of s.teams)if(!s.roster.some(p=>p.teamId===t.id&&p.discordId===t.captain))t.captain="";
}
function preparing(s,t){return s.status==="active"&&s.stage==="prep"&&current(s)?.id===t.id;}
function beginTurn(s){
  const t=current(s);s.stage="prep";s.turn={teamId:t.id,roll:null,mode:"normal",remaining:0,direction:1,landedHelm:false,shop:false,shopBlocked:false};
  t.prepUsed=0;t.prepLimit=t.effects.overloadNext?2:1;delete t.effects.overloadNext;
}
function completeChallenge(s,t,ctx,method){
  const c=t.challenge;
  requireThat(c?.status==="active","No unfinished active challenge.");
  c.status="complete";c.completedAt=ctx.now;c.completedBy=method;t.shards+=c.reward;
}
function drawChallenge(s,t,ctx){
  const diff=DATA.tiles[t.position].difficulty,pool=DATA.challenges.filter(c=>c.difficulty===diff);
  const ch=pool[ctx.rng(pool.length)];
  const scheduled=roundTime(s,s.round+1);
  const deadline=new Date(scheduled>nowMs(ctx)?scheduled:nowMs(ctx)+12*3600000).toISOString();
  t.challenge={instanceId:uuid(),challengeId:ch.id,name:ch.name,difficulty:diff,reward:REWARDS[diff],startedAt:ctx.now,deadline,status:"active",progress:"",assignedRound:s.round};
  t.challenge.goal=challengeGoal(t.challenge);
  if(t.effects.nexus){delete t.effects.nexus;completeChallenge(s,t,ctx,"Abyssal Nexus");}
}
function archiveChallenge(s,t,ctx){
  const c=t.challenge;if(!c)return "";
  requireThat(!s.proofs.some(p=>p.instanceId===c.instanceId&&p.status==="pending"),"Review or reject all pending evidence for this challenge before moving.");
  let result="";
  if(c.status==="active"){
    c.status="failed";c.lost=lose(s,t,c.reward);result=` Previous challenge failed (−${c.lost} shards).`;
  }
  s.challengeHistory.push({...c,teamId:t.id,endedAt:ctx.now});t.challenge=null;return result;
}
function finishPath(s,t,ctx){
  const move=s.turn;s.stage="resolve";
  if(s.config.shops.includes(t.position)){
    move.shop=!move.shopBlocked;
    return move.shop?" landed on a shop.":" reached a cursed shop (access blocked).";
  }
  if(move.landedHelm)return " landed on the Helm tile.";
  drawChallenge(s,t,ctx);
  return t.challenge.status==="complete"?` auto-completed a ${t.challenge.difficulty} challenge (+${t.challenge.reward} shards).`:` landed on a ${t.challenge.difficulty} challenge.`;
}
function passShop(s,t){
  if(!s.config.shops.includes(t.position))return;
  if(t.effects.lantern){delete t.effects.lantern;if(s.turn.remaining===0)s.turn.shopBlocked=true;}
}
function advance(s,t,ctx){
  const move=s.turn;
  while(move.remaining>0){
    t.position=mod(t.position+move.direction);move.remaining--;
    passShop(s,t);
    if(t.position===s.helm){
      move.landedHelm=move.remaining===0;s.stage="helm";
      return ` reached tile ${t.position+1}: Helm purchase opportunity.`;
    }
  }
  return finishPath(s,t,ctx);
}
function relocate(s,ctx){
  const options=DATA.tiles.map(x=>x.index).filter(i=>i!==0&&i!==s.helm&&!s.config.shops.includes(i));
  s.helm=options[ctx.rng(options.length)];
}
function authTeam(s,a,ctx,{captain=true,staff=true}={}){
  const own=teamOf(s,ctx.actor);
  if(ctx.staff&&staff)return getTeam(s,a.teamId||own?.id);
  requireThat(own,"You are not assigned to an Iron Odyssey team.",403);
  requireThat(!a.teamId||own.id===a.teamId,"You cannot act for another team.",403);
  if(captain)requireThat(own.captain===ctx.actor,"Only your captain can perform this action.",403);
  return own;
}
function consumeItem(t,id){
  requireThat(count(t.inventory,id)>0,"That item is not in the team's inventory.");
  if(id==="nexus")requireThat(count(t.uses,id)<3,"Abyssal Nexus is limited to three uses per team.");
  if(id==="ice")requireThat(count(t.uses,id)<2,"Ice Barrage is limited to two uses per team.");
  bump(t.inventory,id,-1);bump(t.used,id);bump(t.uses,id);
}
const blockable=new Set(["lantern","serpentine","zamorak","gambit","retribution"]);
function hostile(s,t,target,id){
  requireThat(target.id!==t.id,"Choose another team.");
  if(id==="retribution")requireThat(target.helms>0,"The target must own a Helm.");
  s.pendingHostile={item:id,from:t.id,to:target.id,blocked:false,vengeance:false};
}
function resolveHostile(s,ctx){
  const p=s.pendingHostile;requireThat(p,"There is no hostile effect awaiting resolution.");
  const from=getTeam(s,p.from),to=getTeam(s,p.to);let text;
  if(p.blocked)text=`${to.name} blocked ${itemById(p.item).name} with Dragonfire Shield.`;
  else{
    switch(p.item){
      case "lantern":to.effects.lantern=true;break;
      case "serpentine":to.effects.serpentine=true;break;
      case "zamorak":to.effects.reverse=true;break;
      case "gambit":{
        const affected=[from.challenge,to.challenge].filter(Boolean);
        requireThat(!s.proofs.some(p=>affected.some(c=>c.instanceId===p.instanceId)&&p.status==="pending"),"Review pending evidence for both teams before resolving Gambit.");
        [from.position,to.position]=[to.position,from.position];
        [from.challenge,to.challenge]=[to.challenge,from.challenge];
        if(s.config.gambitCarriesProgress===false){
          for(const t of [from,to])if(t.challenge?.status==="active"){
            const c=t.challenge;s.challengeHistory.push({...c,teamId:t.id===from.id?to.id:from.id,status:"transferred",endedAt:ctx.now});
            t.challenge={...c,instanceId:uuid(),startedAt:ctx.now,progress:"",deadline:new Date(Math.max(Date.parse(c.deadline),roundTime(s,s.round+1),nowMs(ctx)+12*3600000)).toISOString()};
          }
        }
        break;
      }
      case "retribution":{
        requireThat(to.helms>0,"Target no longer has a Helm.");
        to.helms--;from.helms++;s.prizePool+=s.config.retributionPool;
        if(p.vengeance){const loss=lose(s,from,10);to.shards+=loss;}
        break;
      }
      default:throw new GameError("Invalid hostile effect.");
    }
    text=`${from.name} used ${itemById(p.item).name} on ${to.name}.`+(p.vengeance?" Vengeance resolved.":"");
  }
  s.pendingHostile=null;return text;
}
function findChallenge(s,id){
  for(const t of s.teams)if(t.challenge?.instanceId===id)return {t,c:t.challenge};
  return null;
}
function proofLink(value){let url;try{url=new URL(value);}catch{}requireThat(url?.protocol==="https:"&&!url.username&&!url.password&&value.length<=1500,"Provide a valid HTTPS proof link.");return url.href;}
function validateCapture(c,at,ctx){
  const time=Date.parse(at);requireThat(Number.isFinite(time)&&time>=Date.parse(c.startedAt)&&time<=nowMs(ctx)+30000&&time<=Date.parse(c.deadline),"Proof timestamp must be after challenge assignment and before the deadline.");
  requireThat(nowMs(ctx)<=Date.parse(c.deadline),"The challenge submission window has closed.");
  return new Date(time).toISOString();
}
function finalize(s,a,ctx){
  requireThat(s.status==="final"&&s.stage==="idle","Complete all 20 rounds before finalizing.");
  const cutoff=Math.max(roundTime(s,21),...s.teams.filter(t=>t.challenge?.status==="active").map(t=>Date.parse(t.challenge.deadline)));
  requireThat(nowMs(ctx)>=cutoff||trim(a.reason),"The last challenge window is still open. Wait until every actual deadline or supply an early-close reason.");
  requireThat(!s.proofs.some(p=>p.status==="pending"),"Review all pending evidence first.");
  for(const t of s.teams)archiveChallenge(s,t,ctx);
  const mvp=s.roster.find(p=>p.discordId===String(a.mvpDiscordId));
  requireThat(mvp?.teamId,"Select the EHP MVP from the roster.");
  requireThat(trim(a.mvpReason,300),"Record the EHP evidence used to select the MVP.");
  const mvpTeam=getTeam(s,mvp.teamId);mvpTeam.helms++;
  const spent=t=>t.shopSpent+(s.config.countHelms===false?0:t.helmSpent||0);
  const spendMax=Math.max(...s.teams.map(spent)), spenders=s.teams.filter(t=>spent(t)===spendMax);
  const spender=spenders.length===1?spenders[0]:spenders.find(t=>t.id===a.spenderTeamId);
  requireThat(spender,"Choose the Big Spenders bonus recipient from the tied highest spenders.");
  if(spenders.length>1)requireThat(trim(a.spenderReason,300),"Record why the tied Big Spenders recipient was selected.");
  spender.helms++;
  const max=Math.max(...s.teams.map(t=>t.helms)), tied=s.teams.filter(t=>t.helms===max);
  const shards=Math.max(...tied.map(t=>t.shards)), finalists=tied.filter(t=>t.shards===shards);
  const winner=finalists.length===1?finalists[0]:finalists.find(t=>t.id===a.suddenDeathWinner);
  requireThat(winner,"A sudden-death minigame is required. Select its winner from the tied teams.");
  if(finalists.length>1)requireThat(trim(a.suddenDeathReason,300),"Record the sudden-death outcome.");
  s.result={winnerId:winner.id,mvpDiscordId:mvp.discordId,mvpRsn:mvp.rsn,mvpReason:trim(a.mvpReason,300),spenderId:spender.id,
    spenderReason:spenders.length>1?trim(a.spenderReason||"Staff selected among tied highest spenders.",300):"",
    suddenDeath:finalists.length>1?trim(a.suddenDeathReason,300):"",completedAt:ctx.now};
  s.status="complete";return `${winner.name} wins Iron Odyssey with ${winner.helms} Ironman Helms!`;
}
export function reduceGame(raw,a,ctx){
  let s=structuredClone(normalizeState(raw));
  const snapshot=structuredClone(s);delete snapshot.history;delete snapshot.undo;
  const before=structuredClone(s.teams.map(t=>({id:t.id,position:t.position,shards:t.shards,helms:t.helms,shopSpent:t.shopSpent})));
  const priorTurn=s.turn?.teamId||null,priorPool=s.prizePool;ctx={...ctx,rng:ctx.rng||randomInt,actor:String(ctx.actor)};
  requireThat(a&&typeof a.action==="string","Invalid action.");
  requireThat(s.status!=="complete"||a.action==="undo-last","The event is complete and read-only.");
  const name=a.action;let text="",pub="",detail={};
  const memberActions=new Set(["buy-item","use-item","helm-choice","submit-proof"]);
  if(!memberActions.has(name))requireThat(ctx.staff,"Staff only.",403);
  if(s.pendingHostile&&!["undo-last","use-item","resolve-hostile","submit-proof","review-proof","progress","complete-challenge"].includes(name))throw new GameError("Resolve the pending hostile item first.",409);
  switch(name){
    case "undo-last":{
      const r=reason(a),u=s.undo;
      requireThat(u&&s.history.at(-1)?.id===u.id,"No safe recent action to undo. Use a recorded correction.");
      const history=s.history,clock=s.testClock;
      s=structuredClone(u.state);s.history=history;if(clock)s.testClock=clock;
      detail.reason=r;detail.undoOf=u.id;text=pub="Staff reversed the last "+u.action+" action. Scores and state were restored.";break;
    }
    case "exclude-signup":{
      requireThat(s.status==="setup","Only before launch. Use member replacement or removal during the event.");
      const r=reason(a),p=s.roster.find(x=>x.discordId===a.discordId);requireThat(p,"Select a registered member.");
      s.excluded??=[];s.excluded.push({...p,reason:r});s.roster=s.roster.filter(x=>x.discordId!==p.discordId);
      for(const t of s.teams)if(t.captain===p.discordId)t.captain="";
      text="Excluded "+p.rsn+" from the event roster.";detail.reason=r;break;
    }
    case "restore-signup":{
      requireThat(s.status==="setup","Only before launch.");
      const r=reason(a),p=(s.excluded||[]).find(x=>x.discordId===a.discordId);requireThat(p,"Select an excluded member.");
      s.excluded=s.excluded.filter(x=>x.discordId!==p.discordId);const {reason:ignored,...member}=p;s.roster.push({...member,teamId:""});text="Restored "+p.rsn+" to the event roster.";detail.reason=r;break;
    }
    case "change-captain":{
      const r=reason(a),t=getTeam(s,a.teamId);requireThat(s.roster.some(p=>p.teamId===t.id&&p.discordId===a.discordId),"Choose a member of this team.");
      t.captain=a.discordId;text="Staff reassigned the captain of "+t.name+".";detail.reason=r;break;
    }
    case "replace-member":case "remove-member":{
      requireThat(["active","final"].includes(s.status),"Available during the event only.");
      const r=reason(a),p=s.roster.find(x=>x.discordId===a.discordId);requireThat(p,"Select an active participant.");
      const t=getTeam(s,p.teamId),next=ctx.replacement;
      if(name==="replace-member"){
        requireThat(next&&next.discordId&&!s.roster.some(x=>x.discordId===next.discordId||x.rsn.toLowerCase().replace(/[_-]/g," ")===next.rsn.toLowerCase().replace(/[_-]/g," ")),"Replacement must have a unique Discord ID and RSN.");
        s.roster=s.roster.map(x=>x.discordId===p.discordId?{...next,teamId:t.id}:x);
        if(t.captain===p.discordId)t.captain=next.discordId;
        text="Staff replaced "+p.rsn+" with "+next.rsn+" on "+t.name+".";
      }else{
        requireThat(s.roster.some(x=>x.teamId===t.id&&x.discordId!==p.discordId),"A team must retain at least one member.");
        s.roster=s.roster.filter(x=>x.discordId!==p.discordId);
        if(t.captain===p.discordId)t.captain=s.roster.find(x=>x.teamId===t.id).discordId;
        text="Staff removed "+p.rsn+" from "+t.name+".";
      }
      detail.reason=r;break;
    }
    case "sync-roster":{
      requireThat(s.status==="setup","Roster is locked after start.");
      requireThat(ctx.signupOpen===false,"Close signup first.");
      reconcile(s,ctx.roster);text=`Synchronized ${s.roster.length} registrants.`;break;
    }
    case "assign":{
      requireThat(s.status==="setup","Roster is locked after start.");
      const p=s.roster.find(p=>p.discordId===String(a.discordId));requireThat(p,"Unknown registrant.");
      requireThat(!a.teamId||ids.includes(a.teamId),"Invalid team.");
      for(const t of s.teams)if(t.captain===p.discordId)t.captain="";
      p.teamId=a.teamId||"";text=`${p.rsn} assigned to ${p.teamId?getTeam(s,p.teamId).name:"no team"}.`;break;
    }
    case "balance":{
      requireThat(s.status==="setup","Roster is locked after start.");
      shuffled(s.roster,ctx.rng).forEach((p,i)=>p.teamId=ids[i%4]);
      for(const t of s.teams)t.captain="";
      text="Randomized equally sized teams; captains reset.";break;
    }
    case "team":{
      requireThat(s.status==="setup","Teams are locked after start.");
      const t=getTeam(s,a.teamId), n=trim(a.name,50);requireThat(n,"Enter a team name.");
      requireThat(!s.teams.some(x=>x.id!==t.id&&x.name.toLowerCase()===n.toLowerCase()),"Team names must be distinct.");
      const id=String(a.captain||"");requireThat(!id||s.roster.some(p=>p.discordId===id&&p.teamId===t.id),"Captain must belong to this team.");
      t.name=n;t.captain=id;text=`Updated ${n}.`;break;
    }
    case "configure":{
      requireThat(s.status==="setup","Configuration is locked after start.");
      const date=trim(a.startDate,12);
      requireThat(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date),"Choose a valid start date.");
      requireThat(Array.isArray(a.shops)&&a.shops.length===4&&new Set(a.shops).size===4&&a.shops.every(i=>integer(i,1,47)),"Choose four distinct non-start shop tiles.");
      requireThat(integer(a.helm,1,47)&&!a.shops.includes(a.helm),"Helm tile cannot overlap a shop or Start.");
      requireThat(integer(a.serpentineExtra,0,100000000)&&integer(a.retributionPool,0,100000000),"Enter whole shard amounts for both ambiguous shop effects.");
      s.config={startDate:date,shops:a.shops,helm:a.helm,serpentineExtra:a.serpentineExtra,retributionPool:a.retributionPool,allowDebt:a.allowDebt===true,countHelms:a.countHelms!==false,freezeKeepsChallenge:a.freezeKeepsChallenge!==false,gambitCarriesProgress:a.gambitCarriesProgress!==false};s.helm=a.helm;
      text="Saved event configuration.";break;
    }
    case "reveal-rules":{
      requireThat(s.status==="setup","Rules are already revealed.");s.publicRules=a.reveal===true;text="Updated rulebook visibility.";break;
    }
    case "start":{
      requireThat(s.status==="setup"&&ctx.signupOpen===false,"Close registration before starting.");
      requireThat(s.config.startDate&&s.config.serpentineExtra!==null&&s.config.retributionPool!==null,"Save event configuration first.");
      const excluded=new Set((s.excluded||[]).map(p=>p.discordId));
      const currentIds=ctx.roster.filter(p=>!excluded.has(String(p.discord_id))).map(p=>JSON.stringify([String(p.discord_id),String(p.rsn),String(p.timezone),p.captain_interest===true])).sort().join(","),saved=s.roster.map(p=>JSON.stringify([p.discordId,p.rsn,p.timezone,p.captainInterest])).sort().join(",");
      requireThat(currentIds===saved&&s.roster.length>=4&&s.roster.every(p=>ids.includes(p.teamId)),"Sync and assign every registrant first (minimum four).");
      requireThat(s.teams.every(t=>s.roster.some(p=>p.teamId===t.id&&p.discordId===t.captain)),"Select a captain for each team.");
      s.order=shuffled(ids,ctx.rng);s.status="active";s.publicRules=true;
      text=pub="Iron Odyssey has started! Play order: "+s.order.map(id=>getTeam(s,id).name).join(", ")+".";
      break;
    }
    case "begin-round":{
      requireThat(s.status==="active"&&s.stage==="idle"&&s.round<20,"Finish the current round first.");
      requireThat(nowMs(ctx)>=roundTime(s,s.round+1)||trim(a.reason),"The next scheduled movement has not arrived; enter a reason to start early.");
      s.round++;s.turnIndex=0;beginTurn(s);text=pub=`Movement round ${s.round}/20, Day ${Math.ceil(s.round/2)} (${s.round%2?"8 AM":"8 PM"} EST). ${current(s).name} goes first.`;detail.reason=trim(a.reason);break;
    }
    case "roll":{
      requireThat(s.status==="active"&&s.stage==="prep","The current team must be in its preparation step.");
      const t=current(s);const turn=s.turn;
      if(t.effects.freeze){turn.mode="freeze";turn.roll=[];delete t.effects.freeze;}
      else if(t.effects.compass){turn.mode="compass";turn.roll=[];delete t.effects.compass;}
      else{
        const countDice=t.effects.double?2:1;
        if(a.roll!==undefined&&a.roll!==null){
          requireThat(Array.isArray(a.roll)&&a.roll.length===countDice&&a.roll.every(v=>integer(v,1,6)),"Enter the correct number of wheel results (1–6).");turn.roll=[...a.roll];
        }else turn.roll=Array.from({length:countDice},()=>ctx.rng(6)+1);
        delete t.effects.double;
        turn.direction=t.effects.reverse?-1:1;delete t.effects.reverse;
      }
      s.stage="rolled";text=pub=`${t.name}: ${turn.mode==="normal"?"rolled "+turn.roll.join(" + "):turn.mode==="freeze"?"is frozen":"uses Guthixian Compass"}.`;break;
    }
    case "move":{
      requireThat(s.status==="active"&&s.stage==="rolled","Roll before resolving movement.");
      const t=current(s),turn=s.turn;
      if(!(turn.mode==="freeze"&&s.config.freezeKeepsChallenge!==false)&&t.challenge?.status==="active"&&nowMs(ctx)<Date.parse(t.challenge.deadline))requireThat(trim(a.reason),"The previous challenge deadline has not passed. Enter an early-move reason or wait.");
      detail.reason=trim(a.reason);
      if(turn.mode==="freeze"&&s.config.freezeKeepsChallenge!==false){
        if(t.challenge?.status==="active")t.challenge.deadline=new Date(Math.max(Date.parse(t.challenge.deadline),roundTime(s,s.round+1),nowMs(ctx)+12*3600000)).toISOString();
        s.stage="resolve";text=pub=t.name+" remains frozen on tile "+(t.position+1)+". Existing challenge continues.";break;
      }
      const previous=archiveChallenge(s,t,ctx);
      if(turn.mode==="freeze"){s.stage="resolve";text=pub=`${t.name} remains on tile ${t.position+1}.`+previous;break;}
      // A direct compass move does not traverse intermediate tiles.
      if(turn.mode==="compass"){
        const distances=s.config.shops.map(i=>({i,d:Math.min(mod(i-t.position),mod(t.position-i))})).sort((a,b)=>a.d-b.d||a.i-b.i);
        t.position=distances[0].i;passShop(s,t);text=pub=t.name+finishPath(s,t,ctx)+previous;break;
      }
      turn.remaining=turn.roll.reduce((a,b)=>a+b,0);
      text=pub=t.name+advance(s,t,ctx)+previous;break;
    }
    case "helm-choice":{
      requireThat(s.stage==="helm"&&s.status==="active","There is no pending Helm opportunity.");
      const t=authTeam(s,a,ctx);requireThat(t.id===current(s).id,"Only the current team can resolve this opportunity.");
      let msg=a.buy===true?" purchased an Ironman Helm (25 shards).":" skipped a Helm opportunity.";
      if(a.buy===true){debit(s,t,25);t.helms++;t.helmSpent=(t.helmSpent||0)+25;relocate(s,ctx);}
      const next=advance(s,t,ctx);text=pub=t.name+msg+" "+t.name+next;break;
    }
    case "end-turn":{
      requireThat(s.status==="active"&&s.stage==="resolve","Resolve movement and all Helm opportunities first.");
      const t=current(s);s.turn=null;
      if(s.turnIndex===3){s.stage="idle";if(s.round===20)s.status="final";text=pub=`Round ${s.round} complete. Standings: ${s.teams.map(x=>x.name+" "+x.helms+"H / "+x.shards+"S").join("; ")}.`+(s.status==="final"?" Final challenge window is open.":"");}
      else{s.turnIndex++;beginTurn(s);text=pub=`${t.name}'s turn ended. ${current(s).name} prepares.`;}
      break;
    }
    case "buy-item":{
      requireThat(s.status==="active"&&s.stage==="resolve"&&s.turn?.shop,"A shop is only available during the team's shop resolution.");
      const t=authTeam(s,a,ctx);requireThat(t.id===current(s).id,"It is not this team's shop turn.");
      const item=itemById(a.itemId);requireThat(item,"Invalid shop item.");
      const cost=item.cost+(t.effects.serpentine?s.config.serpentineExtra:0);debit(s,t,cost);delete t.effects.serpentine;
      bump(t.inventory,item.id);t.shopSpent+=cost;s.prizePool+=cost;text=pub=`${t.name} purchased ${item.name} for ${cost} shards.`;break;
    }
    case "use-item":{
      requireThat(s.status==="active"||s.status==="final","Items are only available during the event.");
      const t=authTeam(s,a,ctx),item=itemById(a.itemId);requireThat(item,"Invalid item.");
      const id=item.id;
      if(s.pendingHostile)requireThat(["shield","vengeance"].includes(id),"Resolve the pending hostile item first.");
      if(!item.instant&&id!=="vengeance"){
        requireThat(preparing(s,t),"This item must be used before your movement.");requireThat(t.prepUsed<t.prepLimit,"Normal item limit reached for this turn.");t.prepUsed++;
      }
      consumeItem(t,id);let target;
      if(["serpentine","zamorak","ice","gambit","retribution"].includes(id)){target=getTeam(s,a.targetId);requireThat(target.id!==t.id,"Select an opposing team.");}
      switch(id){
        case "lantern":{const others=s.teams.filter(x=>x.id!==t.id);hostile(s,t,others[ctx.rng(others.length)],id);break;}
        case "serpentine":case "zamorak":case "gambit":case "retribution":hostile(s,t,target,id);break;
        case "coin":requireThat(s.stage==="rolled"&&current(s)?.id===t.id&&s.turn.roll?.length===1&&s.turn.roll[0]===1&&!s.turn.rerolled,"Coin requires an unresolved single roll of 1.");s.turn.rerolled=true;s.turn.roll=[ctx.rng(6)+1];break;
        case "dice":requireThat(!t.effects.double,"Ancient Dice already active.");t.effects.double=true;break;
        case "nexus":requireThat(s.status==="active"&&!t.effects.nexus,"Nexus is already active or there are no next turns.");t.effects.nexus=true;break;
        case "vengeance":requireThat(s.pendingHostile?.item==="retribution"&&s.pendingHostile.to===t.id&&!s.pendingHostile.vengeance&&!s.pendingHostile.blocked,"Vengeance requires a pending theft targeting your team.");s.pendingHostile.vengeance=true;break;
        case "compass":requireThat(!t.effects.compass,"Compass already active.");t.effects.compass=true;break;
        case "spellbook":{const restore=itemById(a.restoreId);requireThat(restore&&restore.id!=="spellbook"&&count(t.used,restore.id)>0,"Choose a previously used non-Spellbook item.");bump(t.used,restore.id,-1);bump(t.inventory,restore.id);break;}
        case "ice":requireThat(!target.effects.freeze,"Target is already frozen.");target.effects.freeze=true;break;
        case "shield":requireThat(s.pendingHostile&&s.pendingHostile.to===t.id&&blockable.has(s.pendingHostile.item)&&!s.pendingHostile.blocked,"No blockable hostile item is targeting your team.");s.pendingHostile.blocked=true;break;
        case "overload":requireThat(!t.effects.overloadNext,"Overload already active for the next turn.");t.effects.overloadNext=true;break;
        default:throw new GameError("Unknown item.");
      }
      text=pub=`${t.name} activated ${item.name}`+(id==="coin"?` (reroll: ${s.turn.roll[0]})`:s.pendingHostile&&!["shield","vengeance"].includes(id)?` targeting ${getTeam(s,s.pendingHostile.to).name}; awaiting response`:"")+".";
      break;
    }
    case "resolve-hostile":text=pub=resolveHostile(s,ctx);break;
    case "submit-proof":{
      requireThat(["active","final"].includes(s.status),"Proof submissions are not open.");
      const own=teamOf(s,ctx.actor);requireThat(own,"Only assigned members can submit evidence.",403);
      const found=findChallenge(s,String(a.instanceId));requireThat(found&&found.t.id===own.id&&found.c.status==="active","This is not your current unfinished challenge.",409);
      const captureAt=validateCapture(found.c,a.captureAt,ctx);
      requireThat(ctx.image||trim(a.proofUrl,1501),"Include a proof screenshot or HTTPS link.");
      const quantity=a.quantity===undefined||a.quantity===""?1:Number(a.quantity);
      const goal=challengeGoal(found.c);
      requireThat(integer(quantity,1,goal.target),"Enter a contribution from 1 to the challenge target.");
      const link=ctx.image?"":proofLink(trim(a.proofUrl,1501));
      const related=s.proofs.filter(p=>p.instanceId===found.c.instanceId&&p.submittedBy===ctx.actor);
      requireThat(related.length<20&&related.filter(p=>p.status==="pending").length<5,"Submission limit reached. Ask staff to review your pending evidence.");
      requireThat(!s.proofs.some(p=>p.instanceId===found.c.instanceId&&p.status!=="rejected"&&(ctx.imageHash&&p.imageHash===ctx.imageHash||link&&p.proofUrl===link)),"This evidence has already been submitted for this challenge.",409);
      const proof={id:ctx.id,instanceId:found.c.instanceId,originTeamId:own.id,submittedBy:ctx.actor,rsn:s.roster.find(p=>p.discordId===ctx.actor).rsn,captureAt,submittedAt:ctx.now,source:ctx.image?(ctx.evidenceSource==="discord-upload"?"discord-upload":"website-upload"):"link",imageType:ctx.image?ctx.imageType:null,proofUrl:link,imageHash:ctx.imageHash||undefined,quantity,notes:trim(a.notes,800),status:"pending"};
      s.proofs.push(proof);text=`Evidence submitted for ${own.name}.`;pub=`${own.name} submitted challenge evidence for staff review.`;break;
    }
    case "review-proof":{
      const p=s.proofs.find(p=>p.id===a.proofId);requireThat(p?.status==="pending","Evidence is no longer pending.");
      const found=findChallenge(s,p.instanceId);requireThat(found,"The challenge is no longer active.");
      requireThat(["approved","rejected"].includes(a.decision),"Choose a review decision.");
      if(a.decision==="rejected")reason(a);
      if(a.decision==="approved"){
        const quantity=a.approvedQuantity==null?Number(p.quantity||1):Number(a.approvedQuantity);
        requireThat(integer(quantity,1,p.quantity||1),"Approved quantity must be between 1 and the submitted quantity.");
        p.approvedQuantity=quantity;
      }
      p.status=a.decision;p.reviewedAt=ctx.now;p.reviewedBy=ctx.actor;p.reviewNote=trim(a.reason,800);
      text=pub=`Evidence ${a.decision} for ${found.t.name}.`;
      if(a.decision==="approved"&&found.c.status==="active"&&progressOf(s,found.c).approved>=challengeGoal(found.c).target){completeChallenge(s,found.t,ctx,"approved evidence");pub=`${found.t.name} completed their ${found.c.difficulty} challenge (+${found.c.reward} shards).`;text+=" "+pub;}
      break;
    }
    case "progress":{
      const t=getTeam(s,a.teamId);requireThat(t.challenge?.status==="active","No unfinished challenge.");
      t.challenge.progress=trim(a.progress,800);text=`Updated ${t.name}'s progress.`;break;
    }
    case "complete-challenge":{
      const t=getTeam(s,a.teamId),r=reason(a);
      requireThat(t.challenge?.status==="active","No unfinished challenge.");
      const approved=s.proofs.some(p=>p.instanceId===t.challenge.instanceId&&p.status==="approved");
      requireThat((approved&&progressOf(s,t.challenge).approved>=challengeGoal(t.challenge).target)||a.method==="pet"||a.method==="override","Approve enough contributions to reach the target, or explicitly use a verified pet/staff override.");
      completeChallenge(s,t,ctx,a.method==="pet"?"verified challenge-specific pet":approved?"approved evidence":"staff override");
      text=pub=`${t.name} completed their ${t.challenge.difficulty} challenge (+${t.challenge.reward} shards).`;detail.reason=r;break;
    }
    case "replace-challenge":{
      const t=getTeam(s,a.teamId),r=reason(a),c=t.challenge;
      requireThat(c?.status==="active"&&!c.progress&&!s.proofs.some(p=>p.instanceId===c.instanceId),"Only an untouched challenge can be replaced.");
      const pool=DATA.challenges.filter(x=>x.difficulty===c.difficulty&&x.id!==c.challengeId);
      const chosen=a.challengeId?pool.find(x=>x.id===a.challengeId):pool[ctx.rng(pool.length)];
      requireThat(chosen,"Pick a different challenge of the same difficulty.");
      c.challengeId=chosen.id;c.name=chosen.name;c.instanceId=uuid();c.startedAt=ctx.now;delete c.goal;c.goal=challengeGoal(c);
      requireThat(Date.parse(c.deadline)>nowMs(ctx),"Challenge deadline has already passed.");
      text=`Replaced ${t.name}'s ${c.difficulty} challenge.`;pub=text;detail.reason=r;break;
    }
    case "deadline":{
      const t=getTeam(s,a.teamId),r=reason(a);requireThat(t.challenge?.status==="active","No unfinished challenge.");
      const at=Date.parse(a.deadline);requireThat(Number.isFinite(at)&&at>nowMs(ctx)&&at>Date.parse(t.challenge.startedAt),"Choose a future deadline.");
      t.challenge.deadline=new Date(at).toISOString();text=`Adjusted ${t.name}'s challenge deadline.`;detail.reason=r;break;
    }
    case "adjust":{
      requireThat(["active","final"].includes(s.status),"Adjustments require a running event.");const t=getTeam(s,a.teamId),r=reason(a);
      const shard=a.shards??0,helm=a.helms??0,pool=a.pool??0;
      requireThat([shard,helm,pool].every(v=>integer(v,-100000000,100000000))&&(shard||helm||pool),"Enter a nonzero whole-number adjustment.");
      requireThat((s.config.allowDebt||t.shards+shard>=0)&&t.helms+helm>=0&&s.prizePool+pool>=0,"Adjustment would create an invalid balance.");
      t.shards+=shard;t.helms+=helm;s.prizePool+=pool;text=pub=`Staff adjustment for ${t.name} (shards ${shard}, helms ${helm}, prize pool ${pool}).`;detail.reason=r;break;
    }
    case "adjust-shops":{
      requireThat(s.status==="active"&&s.stage==="idle","Shop tiles may be adjusted between rounds.");const r=reason(a);
      requireThat(Array.isArray(a.shops)&&a.shops.length===4&&new Set(a.shops).size===4&&a.shops.every(i=>integer(i,1,47)&&i!==s.helm),"Choose four distinct tiles, not Start or the current Helm.");
      s.config.shops=a.shops;text=pub="Staff adjusted the four shop locations.";detail.reason=r;break;
    }
    case "relocate":{
      requireThat(s.status==="active"&&s.stage==="idle","Special tiles may be adjusted between rounds.");const r=reason(a);
      requireThat(integer(a.helm,1,47)&&!s.config.shops.includes(a.helm),"Invalid Helm tile.");s.helm=a.helm;text=pub=`Staff relocated the Helm tile to ${a.helm+1}.`;detail.reason=r;break;
    }
    case "finalize":text=pub=finalize(s,a,ctx);detail.reason=trim(a.reason);break;
    default:throw new GameError("Unknown action.");
  }
  const affected=s.teams.filter((t,i)=>["position","shards","helms","shopSpent"].some(k=>t[k]!==before[i][k])).map(t=>t.id);
  const referenced=[a.teamId,a.targetId,priorTurn,teamOf(s,ctx.actor)?.id,...affected].filter(id=>ids.includes(id));
  detail.teamIds=[...new Set(referenced)];
  detail.changes=s.teams.map((t,i)=>({teamId:t.id,positionBefore:before[i].position,positionAfter:t.position,
    shards:t.shards-before[i].shards,helms:t.helms-before[i].helms,shopSpend:t.shopSpent-before[i].shopSpent})).filter(c=>c.positionBefore!==c.positionAfter||c.shards||c.helms||c.shopSpend);
  detail.prizePoolDelta=s.prizePool-priorPool;
  for(const key of ["itemId","targetId","restoreId","proofId","instanceId","challengeId","method","decision"])
    if(typeof a[key]==="string")detail[key]=trim(a[key],120);
  // Immutable notification facts: the Discord worker does not infer old challenges
  // from a later game snapshot. Never include private proof URLs or images.
  const notices=[];
  if(["move","helm-choice","resolve-hostile","replace-challenge","undo-last"].includes(name)){
    for(const t of s.teams){
      const old=snapshot.teams.find(x=>x.id===t.id)?.challenge,c=t.challenge;
      if(c&&c.instanceId!==old?.instanceId)notices.push({audience:"team",teamId:t.id,text:t.name+": "+c.name+" · "+c.status+" · deadline "+c.deadline});
    }
  }
  if(s.pendingHostile&&!snapshot.pendingHostile)notices.push({audience:"team",teamId:s.pendingHostile.to,text:"Your team is targeted by "+itemById(s.pendingHostile.item).name+". View the team dashboard to respond before staff resolves it."});
  if(name==="submit-proof"){const p=s.proofs.at(-1);notices.push({audience:"staff",text:getTeam(s,p.originTeamId).name+": new evidence from "+p.rsn+". Review it in Staff controls."});}
  if(name==="review-proof"){const p=s.proofs.find(x=>x.id===a.proofId);if(p)notices.push({audience:"team",teamId:p.originTeamId,text:"Evidence from "+p.rsn+" was "+p.status+" by staff."});}
  if(notices.length)detail.notices=notices;
  const undoable=new Set(["begin-round","roll","move","helm-choice","end-turn","buy-item","use-item","resolve-hostile","adjust","adjust-shops","relocate","replace-challenge","deadline","progress","review-proof","complete-challenge","finalize","change-captain","replace-member","remove-member"]);
  delete s.undo;if(undoable.has(name))s.undo={id:ctx.id,action:name,state:snapshot};
  const entry=record(s,ctx,name,text,pub,detail);
  return {state:s,entry};
}
