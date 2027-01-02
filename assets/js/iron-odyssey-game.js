(() => {
"use strict";
const $=id=>document.getElementById(id), params=new URL("https://odyssey.invalid/"+(location.search||"")).searchParams,
 sandbox=params.getAll("sandbox").length===1&&params.get("sandbox")==="1", invalidMode=(params.has("sandbox")&&!sandbox)||(!sandbox&&params.has("as"))||params.getAll("as").length>1, preview=sandbox?(params.get("as")||""):"",
 scoped=path=>sandbox?path+(path.includes("?")?"&":"?")+"sandbox=1"+(preview?"&as="+encodeURIComponent(preview):""):path,
 endpoint=scoped("/api/iron-odyssey/game"),modeHeaders=sandbox?{"X-Odyssey-Mode":"test"}:{};
const TEAM_ICONS=Object.freeze({t1:"/assets/images/iron-odyssey/team-spider.webp",t2:"/assets/images/iron-odyssey/team-dragon.webp",t3:"/assets/images/iron-odyssey/team-hooded.webp",t4:"/assets/images/iron-odyssey/team-warrior.webp"});
const validTabs=["board","team","rules","shop","log","staff",...(!sandbox&&!invalidMode?["registration"]:[])];
let data=null,busy=false,tab=validTabs.includes((location.hash||"").slice(1))?location.hash.slice(1):"board",selectedTile=0,actingTeam="",lastVersion=-1,evidenceDraft=false;
const E=(tag,attrs={},...children)=>{
  const el=document.createElement(tag);
  for(const [key,val] of Object.entries(attrs)){if(val===undefined||val===null)continue;if(key==="class")el.className=val;else if(key==="style")Object.assign(el.style,val);else if(key.startsWith("on"))el.addEventListener(key.slice(2),val);else if(key==="disabled")el.disabled=val;else if(key==="checked")el.checked=val;else if(key==="value")el.value=val;else el.setAttribute(key,String(val));}
  for(const c of children.flat(Infinity))if(c!==null&&c!==undefined)el.append(c instanceof Node?c:document.createTextNode(String(c)));
  return el;
};
const teamIcon=(t,cls="og-team-icon",attrs={})=>TEAM_ICONS[t.id]?E("img",{src:TEAM_ICONS[t.id],class:cls,alt:"","data-team-id":t.id,...attrs}):null;
const p=text=>E("p",{},text), h=(text,tag="h2")=>E(tag,{},text), card=(title,...children)=>E("section",{class:"og-card"},title?h(title):null,children);
const button=(text,fn,disabled=false,primary=false)=>E("button",{class:"odyssey-button "+(primary?"primary":"secondary"),type:"button",disabled:busy||disabled,onclick:fn},text);
const actions=(...children)=>E("div",{class:"og-actions"},children);
const msg=(text,kind="")=>{$("ogMessage").textContent=text;$("ogMessage").className="odyssey-message "+kind;};
const team=id=>data.teams.find(t=>t.id===id), name=id=>team(id)?.name||"—", current=()=>team(data.order[data.turnIndex]), fmt=value=>Number(value||0).toLocaleString(), date=value=>value?new Date(value).toLocaleString():"—";
const active=()=>["active","final"].includes(data.status);
const statusLabel=()=>({setup:"Not started",active:sandbox?"Rehearsal":"Live",final:"Final challenge window",complete:"Complete"})[data.status]||data.status;
const phase=()=>({idle:"Between movement rounds",prep:"Captain may use items",rolled:"Ready to move",helm:"Helm purchase opportunity",resolve:"Resolving landing tile"})[data.stage]||data.stage;
const canAct=t=>data.staff||data.me?.teamId===t.id&&data.me.captain;
const currentTime=(round)=>data.startDate?new Date(Date.parse(data.startDate+"T13:00:00Z")+(round-1)*43200000).toISOString():null;
async function request(options={}){
 let response;try{response=await fetch(endpoint,{credentials:"same-origin",cache:"no-store",...options,headers:{...options.headers,...modeHeaders}});}catch(e){e.uncertain=true;throw e;}
 const result=await response.json().catch(()=>null);
 if(!response.ok||!result){const e=Error(result?.error||"Event request failed.");e.status=response.status;e.uncertain=!result||response.status>=500;throw e;}return result;
}
async function load(force=false,silent=false){
 const hadData=Boolean(data);
 try{
  const next=await request();if(typeof next.version!=="number"||!Array.isArray(next.teams)||Boolean(next.testMode)!==sandbox)throw Error("Invalid event response.");
  if(force||next.version!==lastVersion||next.staff!==data?.staff||next.signedIn!==data?.signedIn||next.me?.teamId!==data?.me?.teamId){
   data=next;lastVersion=next.version;$("ogApp").hidden=false;render();
  }
  if(!silent||!hadData)msg("Event state loaded.");
  return true;
 }catch(error){
  if(sandbox&&(error.status===401||error.status===403)){
   data=null;lastVersion=-1;$("ogApp").hidden=true;
   for(const id of ["ogPanel","ogKpis","ogTabs"])$(id)?.replaceChildren();
   showTestLogin();
  }
  if(!silent||!data)msg(error.message,"error");return false;
 }
}
async function act(action,fields={},confirmText=""){
 if(busy||!data||confirmText&&!confirm(confirmText))return;
 busy=true;msg("Saving "+action.replaceAll("-"," ")+"…");document.querySelectorAll("#ogPanel button").forEach(b=>b.disabled=true);
 try{
  const options={method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,id:crypto.randomUUID(),version:data.version,...fields,testMode:sandbox})};
  let res;try{res=await request(options);}catch(e){if(!e.uncertain)throw e;res=await request(options);}
  busy=false;const ok=await load(true,true);msg(ok?(res.entry||"Action saved."):"Action saved. Wait for the automatic update or reload the page before continuing.",ok?"success":"error");
 }catch(error){busy=false;await load(true,true);msg(error.uncertain?"Could not confirm the action. Check the action log after refreshing before repeating.":error.message,"error");}
 finally{busy=false;}
}
async function submitEvidence(instanceId,id,v){
 if(busy)return;
 const timestamp=new Date(v.captureAt);
 if(!Number.isFinite(timestamp.getTime())){msg("Enter a valid capture time.","error");return;}
 const link=v.proofUrl.trim();
 if(Boolean(v.image)===Boolean(link)){msg("Choose one screenshot or one HTTPS link.","error");return;}
 if(v.image&&v.image.size>3*1024*1024){msg("Screenshot exceeds 3 MiB. Use an HTTPS evidence link instead.","error");return;}
 const payload=new FormData();
 for(const [k,value] of Object.entries({id,instanceId,captureAt:timestamp.toISOString(),proofUrl:link,notes:v.notes,quantity:v.quantity??1,testMode:sandbox?"1":""}))payload.append(k,value);
 if(v.image)payload.append("image",v.image);
 busy=true;msg("Submitting evidence…");
 const buttons=[...document.querySelectorAll("#ogPanel button")].map(b=>[b,b.disabled]);
 buttons.forEach(([b])=>b.disabled=true);
 try{
  const response=await fetch(scoped("/api/iron-odyssey/proof-submit"),{method:"POST",credentials:"same-origin",cache:"no-store",headers:modeHeaders,body:payload});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result?.ok)throw Error(result?.error||"Evidence request failed. Retry if needed.");
  busy=false;const ok=await load(true,true);
  msg(ok?"Evidence submitted for review.":"Evidence saved. Wait for the automatic update or reload the page before continuing.",ok?"success":"error");
 }catch(error){msg(error.message,"error");}
 finally{busy=false;buttons.forEach(([b,disabled])=>b.disabled=disabled);}
}
const field=(name,label,type="text",value="",opts={})=>({name,label,type,value,opts});
const select=(name,label,options,value="")=>({name,label,type:"select",options,value});
const yes=(name,label,value=false,opts={})=>field(name,label,"checkbox",value,opts);
const teamOpts=(exclude="")=>data.teams.filter(t=>t.id!==exclude).map(t=>[t.id,t.name]);
function form(title,fields,submitLabel,fn,opts={}){
 const controls={};
 const root=E("form",{class:"og-form",oninput:()=>{if(opts.preserveDraft)evidenceDraft=true;},onchange:()=>{if(opts.preserveDraft)evidenceDraft=true;},onsubmit:event=>{event.preventDefault();if(busy)return;const vals={};for(const f of fields){const c=controls[f.name];vals[f.name]=f.type==="checkbox"?c.checked:f.type==="file"?(c.files?.[0]||null):f.type==="number"?(c.value===""?null:Number(c.value)):c.value;}fn(vals);}});
 if(title)root.append(h(title,"h3"));
 if(opts.help)root.append(p(opts.help));
 const grid=E("div",{class:"og-fields"}),advanced=E("div",{class:"og-fields"});
 for(const f of fields){
  let control;
  if(f.type==="select"){control=E("select",{required:!f.options.some(([value])=>value==="")},f.options.map(([value,text])=>E("option",{value},text)));control.value=f.value??"";}
  else if(f.type==="textarea"){control=E("textarea",{maxlength:800,placeholder:f.opts.placeholder||"",required:!!f.opts.required},f.value??"");}
  else if(f.type==="file"){control=E("input",{type:"file",accept:"image/png,image/jpeg,image/webp",id:"ogProofFile"});}
  else if(f.type==="checkbox"){control=E("input",{type:"checkbox",checked:!!f.value});}
  else{control=E("input",{type:f.type,value:f.value??"",min:f.opts.min,max:f.opts.max,step:f.opts.step,placeholder:f.opts.placeholder,maxlength:f.opts.maxlength,required:!!f.opts.required});}
  controls[f.name]=control;(f.opts?.advanced?advanced:grid).append(E("label",{},f.label,control));
 }
 if(fields.some(f=>!f.opts?.advanced))root.append(grid);
 if(fields.some(f=>f.opts?.advanced))root.append(E("details",{class:"og-advanced"},E("summary",{},"Advanced options"),advanced));
 root.append(E("button",{type:"submit",class:"odyssey-button "+(opts.primary?"primary":"secondary"),disabled:busy||opts.disabled},submitLabel));return root;
}
const warning=text=>E("div",{class:"og-warning"},text);
function staffAccessPanel(){
 return card("Staff access required",p("Council and Event Moderators can manage this event. If you already have either role, sign out and sign back in through Account."));
}
function renderMode(){
 const mode=$("ogMode");if(!mode)return;
 if(!sandbox){
  mode.className="";
  mode.hidden=!data.staff;
  if(data.staff)mode.replaceChildren(E("a",{class:"odyssey-button secondary",href:"/iron-odyssey-game.html?sandbox=1#staff"},"Open Test Mode 🧪"));
  else mode.replaceChildren();
  return;
 }
 mode.hidden=false;mode.className="og-test-banner";
 const options=[["","Organizer / staff"],["public","Public (read-only)"],...data.testPlayers.map(m=>[m.id,m.rsn+(m.captain?" · Captain":" · Member")])];
 const selector=E("select",{id:"ogTestRole",onchange:e=>{if(busy)return;location.href="/iron-odyssey-game.html?sandbox=1"+(e.target.value?"&as="+encodeURIComponent(e.target.value):"")+(e.target.value?"#team":"#staff");}},options.map(([value,label])=>E("option",{value},label)));
 selector.value=preview;
 mode.replaceChildren(E("strong",{},"TEST MODE — isolated from live event"),p("All changes, scores and proof stay in this rehearsal. No public Discord announcements."),E("p",{},"Simulated time: "+date(data.testClock)),E("label",{class:"og-select-team"},"Preview as",selector),E("a",{class:"odyssey-button secondary",href:"/iron-odyssey-game.html#staff"},"Exit to live event"));
}
function switchTab(id,updateHash=true){
 if(!validTabs.includes(id))return;
 tab=id;
 if(updateHash)history.replaceState(null,"","#"+id);
 const registration=$("ogRegistrationSection");
 if(registration)registration.hidden=tab!=="registration";
 $("ogPanel").hidden=tab==="registration";
 if(data)render();
 if(tab==="registration"&&typeof window!=="undefined")window.dispatchEvent(new Event("odyssey:registration"));
}
function render(){
 renderMode();
 evidenceDraft=false;
 if(tab==="staff"&&!data.staff&&sandbox)tab="board";
 if(!validTabs.includes(tab))tab="board";
 const registration=$("ogRegistrationSection");if(registration)registration.hidden=tab!=="registration";
 $("ogPanel").hidden=tab==="registration";
 const dateLabel=$("odysseyEventDate");if(dateLabel)dateLabel.textContent=data.startDate?"Starts "+data.startDate+" at 8 AM EST":"Event dates to be announced";
 $("ogSubtitle").textContent=`${statusLabel()} · ${data.startDate?(sandbox?"Practice starts ":"Starts ")+data.startDate+" (8 AM EST)":"Dates to be announced"} · 10 days · 4 teams · 48 tiles`;
 const kpis=[["Event",statusLabel()],["Movement round",data.round+"/20"],["Crystal Shards in prize pool",fmt(data.prizePool)],["Turn",data.stage==="idle"?"—":current()?.name||"—"]];
 $("ogKpis").replaceChildren(...kpis.map(([l,v])=>E("div",{class:"og-kpi"},E("span",{},l),E("strong",{},v))));
 const tabs=[["board","Board & standings"],...(!sandbox?[["registration","Registration"]]:[]),["team","Team dashboard"],["rules","How to play & rules"],["shop","Shop (Magical Wares)"],["log","Action log"],...(data.staff?[["staff","Staff controls"]]:[])];
 $("ogTabs").replaceChildren(...tabs.map(([id,label])=>E("button",{type:"button","aria-current":String(tab===id),onclick:()=>switchTab(id)},label)));
 const renderers={board:boardPanel,team:teamPanel,rules:rulesPanel,shop:shopPanel,log:logPanel,staff:()=>data.staff?staffPanel():staffAccessPanel()};
 if(tab==="registration")$("ogPanel").replaceChildren();else $("ogPanel").replaceChildren(renderers[tab]());
}
function boardPanel(){
 const map=E("div",{class:"og-board-wrap"},E("img",{src:"/assets/images/iron-odyssey-board.webp",alt:"Iron Odyssey board with 48 numbered tile controls."}));
 const info=E("p",{class:"og-selected"});
 function tileInfo(i){
  const tile=data.board[i];
  const description=i===0&&data.round===0?"Everyone starts here; the first challenge comes after movement":i===data.helm?"Ironman Helm · pass or land to buy 1 for 25 shards":data.shops.includes(i)?"Shop · must land here to purchase items":tile.difficulty+" challenge · land to earn "+data.rewards[tile.difficulty]+" shards";
  return "Tile "+(i+1)+(i===0?" (Start)":"")+" · "+description+(data.teams.some(t=>t.position===i)?" · "+data.teams.filter(t=>t.position===i).map(t=>t.name).join(", "):"");
 }
 for(const tile of data.board){
  const kind=tile.index===data.helm?"helm":data.shops.includes(tile.index)?"shop":"";
  const b=E("button",{type:"button",class:"og-tile "+kind+(tile.index===selectedTile?" selected":""),style:{left:tile.x+"%",top:tile.y+"%"},"aria-label":tileInfo(tile.index),title:tileInfo(tile.index),onclick:()=>{selectedTile=tile.index;map.querySelectorAll(".og-tile").forEach(n=>n.classList.remove("selected"));b.classList.add("selected");info.textContent=tileInfo(tile.index);}},tile.index+1);
  map.append(b);
 }
 data.teams.forEach(t=>{
  const tile=data.board[t.position],same=data.teams.filter(x=>x.position===t.position),j=same.indexOf(t);
  const half=(same.length-1)*2.3,center=Math.max(2.3+half,Math.min(97.7-half,tile.x)),offset=(j-(same.length-1)/2)*4.6,below=tile.y<16;
  const icon=teamIcon(t,"og-team-token"+(below?" below":""),{style:{left:(center+offset)+"%",top:(tile.y+(below?2.7:-2.7))+"%"},alt:t.name+" board marker",title:t.name});
  if(icon)map.append(icon);
 });
 info.textContent=tileInfo(selectedTile);
 const legend=E("div",{class:"og-board-legend"},data.teams.map(t=>E("span",{class:"og-pill"},teamIcon(t,"og-legend-icon"),t.name)));
 const tilesLegend=E("div",{class:"og-tile-key"},[["Easy","easy"],["Medium","medium"],["Hard","hard"],["Epic","epic"]].map(([difficulty,color])=>E("span",{class:"og-pill"},E("i",{class:"odyssey-dot "+color}),difficulty+" · "+data.rewards[difficulty]+" shards")),E("span",{class:"og-pill"},E("i",{class:"og-special-dot helm"}),"Helm · pass / land"),E("span",{class:"og-pill"},E("i",{class:"og-special-dot shop"}),"Shop · land only"));
 const board=card(sandbox?"Practice board":"Live board",p("Select a numbered tile to see what happens there. Use the silver and purple numbered markers for the current Helm and shops, not the original illustrated icons."),map,legend,tilesLegend,info);
 const leaderboard=card("Standings",p("Ranked by Ironman Helms, then remaining Crystal Shards."),data.result?warning(name(data.result.winnerId)+" wins Iron Odyssey! MVP: "+data.result.mvpRsn+" · Big Spenders: "+name(data.result.spenderId)):null,
  [...data.teams].sort((a,b)=>b.helms-a.helms||b.shards-a.shards).map(t=>E("div",{class:"og-team-row"},E("div",{class:"og-team-identity"},teamIcon(t),E("div",{},E("strong",{},t.name),E("small",{},"Tile "+(t.position+1)+(t.challenge?" · "+t.challenge.difficulty+" ("+t.challenge.status+")":"")))),E("div",{class:"og-value"},fmt(t.helms),E("small",{},"Helms")),E("div",{class:"og-value"},fmt(t.shards),E("small",{},"Shards")))));
 const round=card("Movement schedule",p(data.status==="setup"?"Registration and team formation are in progress.":`Round ${data.round}/20 · ${phase()}`),data.stage!=="idle"?p("Current team: "+current().name):null,data.turn?.roll?.length?p("Roll: "+data.turn.roll.join(" + ")):null,p("Staff moves every team at 8 AM and 8 PM EST (fixed UTC−5). Members work on the shared challenge between movements; check your team’s exact deadline."),data.startDate&&data.round<20?p("Next scheduled round: "+date(currentTime(data.round+1))):null,p("Play order: "+data.order.map(name).join(" → ")),data.pendingHostile?warning(name(data.pendingHostile.to)+" has an item response opportunity."):null);
 const nextStep=data.status==="setup"?E("div",{class:"og-next-step"},h("New to Odyssey?","h3"),p("Learn the basics before joining. Staff will assign your team after registration closes."),E("a",{href:"#rules"},"How to play & rules"),sandbox?null:E("a",{href:"#registration"},"Registration")):data.me&&active()?E("div",{class:"og-next-step"},h("Your next step","h3"),p("Open your team dashboard to check your active task, exact deadline and proof status."),E("a",{href:"#team"},"Team dashboard")):null;
 return E("div",{class:"og-grid"},board,E("div",{class:"og-stack"},nextStep,leaderboard,round));
}
function selectActing(){
 if(!data.staff)return data.me?team(data.me.teamId):null;
 if(!team(actingTeam))actingTeam=data.me?.teamId||current()?.id||data.teams[0].id;
 return team(actingTeam);
}
function teamChooser(t){
 return data.staff?E("label",{class:"og-select-team"},"View / act as team",E("select",{onchange:e=>{actingTeam=e.target.value;render();}},data.teams.map(x=>E("option",{value:x.id,selected:x.id===t?.id?"selected":undefined},x.name)))):null;
}
function proofCard(proof){
 const proofUrl=proof.source==="link"?proof.proofUrl:scoped("/api/iron-odyssey/proof-image?id="+encodeURIComponent(proof.id));
 const source=({"website-upload":"Website screenshot","discord-upload":"Discord screenshot",link:"Evidence link",plugin:"Stored screenshot"})[proof.source]||"Evidence";
 return E("article",{class:"og-proof"},E("strong",{},proof.rsn+" · "+(proof.status==="pending"?"Awaiting staff review":proof.status)),
   p("Claimed: "+fmt(proof.quantity||1)+(proof.status==="approved"?" · Approved: "+fmt(proof.approvedQuantity??proof.quantity??1):"")),
   p("Declared capture "+date(proof.captureAt)+" · Received "+date(proof.submittedAt)+" · "+source),proof.notes?p(proof.notes):null,
   E("a",{href:proofUrl,target:"_blank",rel:"noopener noreferrer"},"View evidence ↗"),
   proof.reviewNote?p("Staff: "+proof.reviewNote):null,
   data.staff&&proof.status==="pending"?form("Review evidence",[
     select("decision","Decision",[["approved","Approve evidence"],["rejected","Reject evidence"]],"approved"),
     field("approvedQuantity","Approve quantity","number",proof.quantity||1,{min:1,max:proof.quantity||1,required:true}),
     field("reason","Review note (required if rejecting)","textarea")
   ],"Save review",v=>act("review-proof",{proofId:proof.id,...v}),{help:"Approved amounts count toward the target. Reaching it awards Shards once."}):null);
}
function teamPanel(){
 const t=selectActing();
 if(!t&&sandbox)return card("Test team",p("Use the Preview as selector to choose a demo player, or return to organizer mode."));
 if(!t&&sandbox)return card("Your team",p("Select a dummy team member using Preview as above."));
 if(!t)return card("Your team",p(data.signedIn?"Team assignments will appear here after registration closes and staff sets up the teams.":"Sign in with Discord to view your assigned team, current challenge and evidence submissions."),E("a",{class:"odyssey-button primary",href:data.signedIn?"#registration":"/api/auth/login?refresh=1&returnTo=%2Firon-odyssey-game.html%23team"},data.signedIn?"View registration":"Sign in with Discord"));
 const c=t.challenge;
 const heading=card("",E("div",{class:"og-team-heading"},teamIcon(t,"og-team-icon large"),h(t.name)),teamChooser(t),p(data.staff?"Viewing as staff.":data.me?.captain?"You are the team captain. Coordinate tasks, purchases and item decisions.":"You are a team member. Work on the active challenge below and submit your own proof."),E("div",{class:"og-kpis"},[["Helms",t.helms],["Shards",t.shards],["Total spend",t.totalSpent??t.shopSpent],["Tile",t.position+1]].map(([label,v])=>E("div",{class:"og-kpi"},E("span",{},label),E("strong",{},fmt(v))))),h("Roster","h3"),p(t.members.map(m=>m.rsn+(m.captain?" (Captain)":"")).join(", ")||"No members assigned."));
 if(canAct(t)&&data.status==="active"&&data.stage==="helm"&&current()?.id===t.id)heading.append(warning("Your team encountered a Helm tile. Buy ONE Helm for 25 shards or skip this opportunity. Movement continues afterward."),actions(button("Buy Helm · 25 shards",()=>act("helm-choice",{teamId:t.id,buy:true},"Buy one Ironman Helm?"),t.shards<25,true),button("Skip Helm",()=>act("helm-choice",{teamId:t.id,buy:false},"Skip this opportunity?"))));
 if(data.pendingHostile?.to===t.id&&canAct(t))heading.append(warning("An opposing team targeted you with an item. Open Magical Wares to respond before staff resolves."),button("Respond in Magical Wares",()=>{tab="shop";render();}));
 const challenge=card("Active challenge",!c?p(data.status==="setup"?"No challenge yet. Staff will assign the first challenge after the first movement.":data.status==="complete"?"The event has ended.":"No challenge assigned. Wait for your next ordinary challenge-tile landing."):E("div",{class:"og-challenge"},h(c.name||c.difficulty,"h3"),E("div",{class:"og-challenge-status"},E("strong",{},c.status==="active"?"In progress":c.status==="complete"?"Completed — reward earned":c.status),E("span",{},c.difficulty+" · "+c.reward+" shards")),E("div",{class:"og-challenge-deadline"},E("span",{},c.status==="active"?"Submit proof by (your local time)":"Challenge cutoff (your local time)"),E("strong",{},date(c.deadline)),p("Assigned "+date(c.startedAt))),c.status==="active"?p("Work on this task now. Only progress earned after assignment counts. Submit all proof before the deadline; unfinished challenges can deduct shards."):null,c.progress?p(c.progress):null,c.contributions?E("div",{class:"og-contribution"},E("strong",{},fmt(c.contributions.approved)+" / "+fmt(c.contributions.target)+" "+c.contributions.unit+" approved"),E("progress",{value:Math.min(c.contributions.approved,c.contributions.target),max:c.contributions.target}),p(fmt(c.contributions.pending)+" pending review")):null));
 if(c&&c.status==="active"&&active()&&data.me?.teamId===t.id){
  const receipt=crypto.randomUUID();
  challenge.append(form("Submit evidence",[
    field("image","Screenshot (PNG, JPEG or WebP, max 3 MiB)","file"),
    field("proofUrl","Or HTTPS evidence link","url"),
    field("captureAt",sandbox?"Simulated capture time (local)":"Capture time shown in evidence (your local time)","datetime-local",sandbox&&data.testClock?new Date(Date.parse(data.testClock)-new Date(data.testClock).getTimezoneOffset()*60000).toISOString().slice(0,16):"",{required:true}),
    field("quantity","Amount you contributed ("+(c.contributions?.unit||"completion")+")","number",1,{min:1,max:c.contributions?.target||1,required:true}),field("notes","Evidence note","textarea")
  ],"Submit evidence for staff approval",v=>submitEvidence(c.instanceId,receipt,v),{preserveDraft:true,help:sandbox?"Use a disposable screenshot or example HTTPS link and the simulated timestamp. This submission stays in the test database.":"Use one option: upload an original timestamped Clan Events screenshot OR enter an HTTPS link to it. Enter the exact capture time and your contribution amount. Submit before the deadline. Staff approves proof directly; you do not need captain endorsement. /odyssey-proof is available in Discord if enabled."}));
 }
 if(c&&c.status==="active"&&data.staff){
  challenge.append(form("Progress", [field("progress","Progress note","textarea",c.progress||"")],"Save progress",v=>act("progress",{teamId:t.id,...v})),
  form("Complete challenge", [select("method","Completion basis",[["pet","Verified challenge-specific pet"],["override","Staff override"]],"override"),field("reason","Evidence / reason","textarea","",{required:true})],"Award shards",v=>act("complete-challenge",{teamId:t.id,...v},"Mark this challenge complete and grant its reward once?")),
  form("Replace untouched challenge",[select("challengeId","Same difficulty replacement",[["","Random draw"],...data.challengeLibrary.filter(x=>x.difficulty===c.difficulty&&x.id!==c.challengeId).map(x=>[x.id,x.name])],""),field("reason","Reason","text","",{required:true})],"Replace challenge",v=>act("replace-challenge",{teamId:t.id,...v},"Replace this untouched challenge?")),
  form("Deadline override",[field("deadline","New local cutoff","datetime-local",new Date(Date.parse(c.deadline)-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16),{required:true}),field("reason","Reason","text","",{required:true})],"Update deadline",v=>act("deadline",{teamId:t.id,deadline:new Date(v.deadline).toISOString(),reason:v.reason})));
 }
 const evidence=card("Challenge evidence",...data.proofs.filter(p=>p.originTeamId===t.id||p.instanceId===c?.instanceId).slice().reverse().map(p=>proofCard(p)));
 if(!data.proofs.some(p=>p.originTeamId===t.id||p.instanceId===c?.instanceId))evidence.append(p("No evidence submitted."));
 const teamLog=(data.staff?data.history.filter(x=>x.detail?.teamIds?.includes(t.id)):data.teamHistory||[]).slice().reverse();
 const ownLog=card("Team action log",teamLog.length?teamLog.map(e=>E("div",{class:"og-log-row"},E("time",{},date(e.at)+" · Round "+e.round),E("span",{},e.text))):p("No recorded team actions."));
 const past=card("Challenge history",...(data.challengeHistory.filter(c=>c.teamId===t.id).slice().reverse().map(c=>E("div",{class:"og-log-row"},E("strong",{},c.name+" · "+c.status),E("span",{},c.status==="complete"?"+ "+c.reward+" shards":c.status==="transferred"?"Transferred":"− "+(c.lost||0)+" shards")))));
 return E("div",{class:"og-grid"},E("div",{class:"og-stack"},heading,challenge,evidence),E("div",{class:"og-stack"},card("Inventory",...Object.entries(t.inventory||{}).filter(([,v])=>v>0).map(([id,v])=>p((data.items.find(x=>x.id===id)?.name||id)+" × "+v)),button("Open shop and use items",()=>{tab="shop";render();})),past,ownLog));
}
// UI-only organization: every official rule is displayed verbatim in its category.
const ruleCategories=[
 ["overview","Quick reference",[]],
 ["setup","Event setup",["OBJECTIVE","GAME SETUP","BOARD"]],
 ["movement","Turns & movement",["TURNS & MOVEMENT"]],
 ["challenges","Challenges",["CHALLENGES"]],
 ["evidence","Proof & submissions",["PROOF & SUBMISSIONS"]],
 ["economy","Shards & Helms",["ECONOMY","IRONMAN HELMS","MINIGAMES"]],
 ["shop","Shop & items",["SHOP & ITEMS"]],
 ["conduct","Fair play & staff",["FAIR PLAY","RECORD KEEPING","STAFF"]],
 ["final","Final scoring",["END GAME"]]
];
const ruleSectionName={"OBJECTIVE":"Objective","GAME SETUP":"Game setup","BOARD":"Board","TURNS & MOVEMENT":"Turns & movement","CHALLENGES":"Challenges","PROOF & SUBMISSIONS":"Proof & submissions","ECONOMY":"Crystal Shards","IRONMAN HELMS":"Ironman Helms","MINIGAMES":"Minigames","SHOP & ITEMS":"Shop & items","FAIR PLAY":"Fair play","RECORD KEEPING":"Record keeping","STAFF":"Staff","END GAME":"End game"};
let ruleCategory="overview",ruleQuery="",openRules=new Set(),rosterQuery="",rosterUnassigned=false;
function rulesPanel(){
 const guide=()=>globalThis.IronOdysseyGuide?.render()||p("The How to Play guide could not load. Reload the page.");
 if(!data.rules.length)return E("div",{class:"og-stack"},h("How to play"),guide(),card("Official rulebook",p("The full official rules and shop item catalogue will be revealed by staff."),sandbox?null:p("Council and Event Moderators who cannot access the rulebook should sign out and sign back in through Account.")));
 const categories=[...ruleCategories],categoryFor=section=>ruleCategories.find(c=>c[2].includes(section))?.[0]||"other";
 const official=data.rules.map((r,i)=>{const section=String(r.section).toUpperCase();return {...r,group:ruleSectionName[section]||r.section,category:categoryFor(section),key:"rule-"+r.number+"-"+i};});
 if(official.some(r=>r.category==="other"))categories.push(["other","Other rules",[]]);
 const m=data.mechanics||{};
 const clarifications=[
  ["movement","Movement clock","Movement uses fixed EST (UTC−5), at 8 AM and 8 PM."],
  ["challenges","Failed challenge balance",m.allowDebt?"Failed challenge balances may go below zero.":"Failed challenge balances floor at zero."],
  ["shop","Serpentine Helm","Configured additional charge: "+(m.serpentineExtra??"TBA")+" shards."],
  ["shop","Saradomin's Retribution","Configured prize-pool addition: "+(m.retributionPool??"TBA")+" shards."],
  ["shop","Ice Barrage (Freeze)",m.freezeKeepsChallenge!==false?"The affected team keeps its active challenge, with its deadline extended until the next movement.":"The affected team's active challenge closes when its frozen turn is resolved."],
  ["shop","TzKal-Zuk's Gambit",m.gambitCarriesProgress!==false?"Approved partial progress follows the swapped challenge. Private screenshots and previously awarded shards do not transfer.":"Approved partial progress does not follow the swapped challenge."],
  ["final","Big Spenders",m.countHelms!==false?"All purchases, including Ironman Helms, count toward the Big Spenders bonus.":"Only shop purchases count toward the Big Spenders bonus."],
  ["final","Final challenge cutoff","The final cutoff respects the latest actual challenge deadline; staff must review pending proof before finalizing."]
 ].map(([category,title,text],i)=>({category,title,text,group:"Event clarifications",section:"Event clarifications",key:"clarification-"+i,clarification:true}));
 const all=[...official,...clarifications];
 if(!categories.some(c=>c[0]===ruleCategory))ruleCategory="overview";
 const root=E("div",{class:"og-rules-page"});
 const input=E("input",{type:"search",class:"og-search",id:"ogRuleSearch",placeholder:"Search the entire rulebook…","aria-label":"Search all rules",value:ruleQuery,oninput:()=>{ruleQuery=input.value;draw();}});
 const clear=E("button",{type:"button",class:"odyssey-button secondary",onclick:()=>{input.value="";ruleQuery="";draw();}},"Clear");
 const nav=E("nav",{class:"og-rule-nav","aria-label":"Rulebook categories"});
 const mobile=E("select",{id:"ogRuleCategory","aria-label":"Rule category",onchange:e=>choose(e.target.value)},categories.map(([id,label])=>E("option",{value:id},label)));
 const content=E("section",{class:"og-rules-content","aria-label":"Selected rules"});
 const results=E("p",{class:"og-rule-results",role:"status","aria-live":"polite"});
 const choose=id=>{ruleCategory=id;ruleQuery="";input.value="";draw();};
 function quickLink(id,label){return E("button",{type:"button",class:"og-rule-link",onclick:()=>choose(id)},label+" →");}
 function overview(){
  return E("div",{class:"og-stack"},h("Quick reference — How to play"),guide(),p("Use the categories to read the official rules and current event clarifications."));
 }
 function titleOf(r){return E("span",{class:"og-rule-title"},r.title,r.clarification?null:E("small",{class:"og-rule-number"},"Rule "+r.number));}
 function clarificationBox(rows){
  return rows.length?E("aside",{class:"og-rule-clarifications"},h("Current event clarifications","h3"),rows.map(r=>E("div",{class:"og-clarification"},E("strong",{},r.title),p(r.text)))):null;
 }
 function categoryContent(){
  const label=categories.find(c=>c[0]===ruleCategory)?.[1]||"Rules",rows=official.filter(r=>r.category===ruleCategory),section=E("div",{class:"og-rule-category"});
  const toggle=E("button",{type:"button",class:"odyssey-button secondary",onclick:()=>{const expand=!rows.every(r=>openRules.has(r.key));for(const r of rows)expand?openRules.add(r.key):openRules.delete(r.key);draw();}} ,rows.every(r=>openRules.has(r.key))?"Collapse all":"Expand all");
  section.append(E("header",{class:"og-rule-content-head"},h(label),rows.length?toggle:null));
  const clarificationsNode=clarificationBox(clarifications.filter(r=>r.category===ruleCategory));if(clarificationsNode)section.append(clarificationsNode);
  for(const group of [...new Set(rows.map(r=>r.group))]){
   const entries=rows.filter(r=>r.group===group);
   const groupNode=E("div",{class:"og-rule-group"});
   if(group!==label||new Set(rows.map(r=>r.group)).size>1)groupNode.append(h(group,"h3"));
   for(const r of entries){
    const d=E("details",{class:"og-rule-detail","data-rule":String(r.number),ontoggle:()=>{d.open?openRules.add(r.key):openRules.delete(r.key);toggle.textContent=rows.every(r=>openRules.has(r.key))?"Collapse all":"Expand all";}},E("summary",{},titleOf(r)),E("div",{class:"og-rule-body"},p(r.text)));
    d.open=openRules.has(r.key);
    groupNode.append(d);
   }
   section.append(groupNode);
  }
  return section;
 }
 function searchContent(query){
  const terms=query.toLowerCase().trim().split(/\s+/);
  const matches=all.filter(r=>terms.every(term=>[r.title,r.section,r.group,r.text,r.number===undefined?"":"Rule "+r.number,categories.find(c=>c[0]===r.category)?.[1]].join(" ").toLowerCase().includes(term)));
  results.textContent=matches.length+" matching "+(matches.length===1?"entry":"entries");
  const list=E("div",{class:"og-rule-category"},h("Search results"));
  for(const [id,label] of categories.filter(c=>c[0]!=="overview")){
   const rows=matches.filter(r=>r.category===id);
   if(rows.length)list.append(E("section",{class:"og-rule-group"},h(label,"h3"),rows.map(r=>E("article",{class:"og-rule-search-result"},titleOf(r),p(r.text)))));
  }
  if(!matches.length)list.append(p("No matching rules. Try another keyword or rule number."));
  return list;
 }
 function draw(){
  const searching=Boolean(ruleQuery.trim());clear.hidden=!ruleQuery;results.hidden=!searching;
  if(!searching)results.textContent="";
  nav.replaceChildren(...categories.map(([id,label])=>E("button",{type:"button","aria-current":String(!searching&&ruleCategory===id),onclick:()=>choose(id)},label)));
  mobile.value=ruleCategory;
  content.replaceChildren(searching?searchContent(ruleQuery):ruleCategory==="overview"?overview():categoryContent());
 }
 root.append(E("header",{class:"og-card og-rule-header"},h("Official rulebook"),E("div",{class:"og-rule-searchbar"},input,clear),results),E("div",{class:"og-rule-layout"},E("aside",{class:"og-rule-sidebar"},nav,E("label",{class:"og-rule-mobile",for:"ogRuleCategory"},"Category",mobile)),content));
 draw();return root;
}
function shopPanel(){
 if(!data.items.length)return card("Magical Wares",p("Shop items will be revealed by staff. Your captain can buy them only when your team lands on a shop during its turn, unless an item specifically grants an exception. Passing a shop does not open it. Owned instant items can be used when their trigger allows."));
 const t=selectActing(),shopAllowed=t&&canAct(t)&&data.status==="active"&&data.stage==="resolve"&&data.turn?.teamId===t.id&&data.turn.shop;
 const shopStatus=shopAllowed?"Shop open — purchase items before staff ends this turn.":!t?"Browse item descriptions. Only the assigned captain or staff can make purchases and item decisions.":!canAct(t)?"You can browse the catalogue. Your captain handles purchases and activations.":"Shop closed — your team must land directly on a shop during its turn to buy items.";
 const root=E("div",{class:"og-stack"},card("Magical Wares",t?teamChooser(t):null,t?p(t.name+" · "+fmt(t.shards)+" Crystal Shards available."):null,E("div",{class:"og-shop-state "+(shopAllowed?"open":"")},E("strong",{},shopStatus),p("Passing a shop does not open it. Purchased items stay in inventory; use each item only at its specified trigger.")),data.pendingHostile?warning(`${name(data.pendingHostile.from)} → ${name(data.pendingHostile.to)}: ${data.items.find(x=>x.id===data.pendingHostile.item)?.name}. Staff resolves after the response window.`):null));
 const grid=E("div",{class:"og-shop-grid"});
 for(const item of data.items){
  const inventory=t?.inventory?.[item.id]||0;
  const itemCard=E("article",{class:"og-card og-shop-item"},E("header",{},h(item.name,"h3"),E("span",{class:"og-price"},item.cost+" shards")),p(item.description),item.id==="serpentine"?p("Configured extra: "+(data.mechanics?.serpentineExtra??"TBA")+" shards."):item.id==="retribution"?p("Configured prize-pool increase: "+(data.mechanics?.retributionPool??"TBA")+" shards."):null,E("div",{},E("span",{class:"og-pill"},item.instant?"Instant":"Before movement"),t?E("span",{class:"og-pill"},"Owned: "+inventory):null));
  if(t&&canAct(t)&&active()){
   const extra=t.effects?.serpentine?data.mechanics?.serpentineExtra||0:0;
   itemCard.append(button("Buy "+item.name,()=>act("buy-item",{teamId:t.id,itemId:item.id},"Purchase "+item.name+"?"),!shopAllowed||t.shards<item.cost+extra));
   if(inventory){
    const fields=[];
    if(["serpentine","zamorak","ice","gambit","retribution"].includes(item.id))fields.push(select("targetId","Target team",teamOpts(t.id),teamOpts(t.id)[0]?.[0]));
    if(item.id==="spellbook"){const restores=data.items.filter(x=>x.id!=="spellbook"&&(t.used?.[x.id]||0)>0).map(x=>[x.id,x.name]);fields.push(select("restoreId","Restore item",restores,restores[0]?.[0]));}
    const before=data.status==="active"&&data.stage==="prep"&&current()?.id===t.id;
    let available=item.instant||item.id==="vengeance"||before;
    if(item.id==="coin")available=data.stage==="rolled"&&current()?.id===t.id&&data.turn?.roll?.length===1&&data.turn.roll[0]===1&&!data.turn.rerolled;
    if(item.id==="shield"||item.id==="vengeance")available=data.pendingHostile?.to===t.id;
    if(data.pendingHostile&&!["shield","vengeance"].includes(item.id))available=false;
    itemCard.append(form("",fields,"Activate item",v=>act("use-item",{teamId:t.id,itemId:item.id,...v},"Activate "+item.name+"?"),{disabled:!available}));
   }
  }
  grid.append(itemCard);
 }
 root.append(grid);return root;
}
function logPanel(){
 const list=card(sandbox?"TEST action log":"Event action log",data.history.length?data.history.slice().reverse().map(e=>E("div",{class:"og-log-row"},E("time",{},date(e.at)+" · Round "+e.round),E("span",{},e.text),data.staff&&e.detail?.reason?p("Reason: "+e.detail.reason):null)):p("No actions yet."));
 return list;
}
function download(filename,content,type){if(sandbox)filename="TEST-"+filename;const url=URL.createObjectURL(new Blob([content],{type}));const a=E("a",{href:url,download:filename});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csvCell(v){let s=String(v??"");if(/^\s*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function csv(name,rows){download(name,"\uFEFF"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n"),"text/csv;charset=utf-8");}
function staffPanel(){
 const root=E("div",{class:"og-stack"});
 if(sandbox){
  root.append(card("Practice event",p("Shared staff rehearsal. Reset clears only the TEST event, its evidence and receipts, then creates four teams with two practice players each. Example shop values are for testing only."),
   actions(button(data.testClock?"Reset test event":"Initialize test event",()=>act("reset-test",{},data.testClock?"Clear all TEST scores, evidence and actions and start a new rehearsal?":"Create a separate practice event?"),false,true),
   button("Advance to next movement cutoff",()=>act("advance-test-clock",{step:"next"}),!data.testClock||data.status==="complete"),
   button("+1 simulated hour",()=>act("advance-test-clock",{step:"hour"}),!data.testClock||data.status==="complete"),
   button("+12 simulated hours",()=>act("advance-test-clock",{step:"halfday"}),!data.testClock||data.status==="complete"))));
  if(!data.testClock)return root;
 }
 const pending=data.proofs.filter(p=>p.status==="pending");
 root.append(card("Action queue",p(pending.length+" proof submission"+(pending.length===1?"":"s")+" awaiting staff review."),pending.length?pending.map(p=>proofCard(p)):p("No evidence to review."),data.pendingHostile?warning("A hostile item needs a response before movement can continue."):null));
 if(data.undoAvailable)root.append(E("details",{class:"og-card"},E("summary",{},"Correct last action"),form("Undo "+data.undoAvailable.action.replaceAll("-"," "),[field("reason","Why are you undoing this?","text","",{required:true})],"Undo last action",v=>act("undo-last",v,"Restore the state immediately before the last action? This creates a correction receipt."))));
 const exportControls=E("details",{class:"og-card"},E("summary",{},"Export event records"),p("Download audited event records if needed."),actions(button("Export full event JSON",()=>download("iron-odyssey-event.json",JSON.stringify(data,null,2),"application/json")),button("Export action log CSV",()=>csv("iron-odyssey-actions.csv",[["Timestamp","Round","Actor","Action","Description","Reason"],...data.history.map(e=>[e.at,e.round,"'"+e.actor,e.action,e.text,e.detail?.reason])])),button("Export roster CSV",()=>csv("iron-odyssey-teams.csv",[["RSN","Discord ID","Team","Captain","Timezone"],...data.roster.map(p=>[p.rsn,"'"+p.discordId,name(p.teamId),team(p.teamId)?.captain===p.discordId?"Yes":"No",p.timezone])]))));
 if(data.status==="setup"){
  const cfg=data.config;
  root.append(card("Setup checklist",p("1. Save event settings. 2. Close registration and sync the roster. 3. Assign players and choose four captains. 4. Start the event using the readiness checklist below.")));
  root.append(card("Event configuration",warning("Confirm the board direction, special tile numbers and ambiguous shop effects before starting. Shop and Helm positions are numbered clockwise from the illustrated Start."),
   form("",[field("startDate","Day 1 (8 AM EST)","date",cfg.startDate,{required:true}),field("shops","Four shop tile numbers","text",cfg.shops.map(x=>x+1).join(", "),{required:true,advanced:true}),field("helm","Initial Helm tile","number",cfg.helm+1,{min:2,max:48,required:true,advanced:true}),field("serpentineExtra","Serpentine extra shards","number",cfg.serpentineExtra??3,{min:0,required:true,advanced:true}),field("retributionPool","Retribution prize-pool shards","number",cfg.retributionPool??25,{min:0,required:true,advanced:true}),yes("allowDebt","Allow negative shard balances",cfg.allowDebt,{advanced:true}),yes("countHelms","Count Helm purchases toward Big Spenders",cfg.countHelms!==false,{advanced:true}),yes("freezeKeepsChallenge","Frozen teams keep their challenge",cfg.freezeKeepsChallenge!==false,{advanced:true}),yes("gambitCarriesProgress","Approved progress follows swapped challenges",cfg.gambitCarriesProgress!==false,{advanced:true})],"Save configuration",v=>act("configure",{...v,shops:v.shops.split(",").map(x=>Number(x.trim())-1),helm:v.helm-1}),{help:"Set the start date. Review Advanced options to confirm special tile locations and the two custom item-effect costs (the workbook uses 3M / 25M; current defaults are 3 / 25 shards).",primary:true}),
   actions(button(data.publicRules?"Hide official rulebook":"Reveal official rulebook",()=>act("reveal-rules",{reveal:!data.publicRules})))));
  const assigned=data.roster.filter(r=>r.teamId).length;
  const roster=card("Team formation",p(sandbox?"The eight dummy signups are already assigned.":"Close registration, sync the roster, verify each RSN and Discord identity, then assign teams and captains."),
   E("div",{class:"og-roster-metrics"},E("span",{},E("strong",{},data.roster.length)," synced"),E("span",{},E("strong",{},assigned)," assigned"),E("span",{},E("strong",{},data.roster.length-assigned)," unassigned")),
   actions(sandbox?null:E("a",{class:"odyssey-button secondary",href:"#registration"},"Signup controls"),button(sandbox?"Sync dummy roster":"Sync closed signup roster",()=>act("sync-roster")),button("Randomize equal-sized teams",()=>act("balance",{},"Replace assignments with a random equal-size distribution and reset captains?"),data.roster.length<4)));
  if(!data.roster.length)roster.append(E("div",{class:"og-roster-empty"},E("strong",{},"No synced players"),p(sandbox?"Initialize the practice roster, then sync again.":"Once registration closes, sync the signup roster to assign players. You can set team names below in the meantime.")));
  else{
   const rows=data.roster.map(r=>({r,el:E("div",{class:"og-roster-row"},E("div",{class:"og-roster-person"},E("strong",{},r.rsn),E("small",{},[r.discordName?"Discord: "+r.discordName:"",r.timezone,r.captainInterest?"Interested in captain":"",team(r.teamId)?.captain===r.discordId?"Current captain":""].filter(Boolean).join(" · "))),
    form("",[select("teamId","Team",[["","Unassigned"],...teamOpts()],r.teamId)],"Save assignment",v=>{if(v.teamId!==r.teamId)act("assign",{discordId:r.discordId,...v});else msg("Assignment is unchanged.");}))}));
   const count=E("p",{class:"og-roster-result",role:"status","aria-live":"polite"}),search=E("input",{type:"search",class:"og-search",placeholder:"Search players…","aria-label":"Search roster",value:rosterQuery,oninput:()=>{rosterQuery=search.value;filterRoster();}}),check=E("input",{type:"checkbox",checked:rosterUnassigned,onchange:e=>{rosterUnassigned=e.target.checked;filterRoster();}});
   function filterRoster(){let shown=0;for(const {r,el} of rows){const match=(!rosterUnassigned||!r.teamId)&&[r.rsn,r.discordName,r.discordId,r.timezone,name(r.teamId)].join(" ").toLowerCase().includes(rosterQuery.trim().toLowerCase());el.hidden=!match;if(match)shown++;}count.textContent=shown+" of "+rows.length+" players";}
   roster.append(E("div",{class:"og-roster-filter"},search,E("label",{},check,"Unassigned only")),count,E("div",{class:"og-roster-list"},rows.map(x=>x.el)));filterRoster();
  }
  if(data.roster.length)roster.append(E("details",{class:"og-advanced"},E("summary",{},"Exclude an invalid / withdrawn registration"),form("",[select("discordId","Member",data.roster.map(r=>[r.discordId,r.rsn])),field("reason","Reason","text","",{required:true})],"Exclude",v=>act("exclude-signup",v,"Exclude this registration from the event roster?"))));
  if(data.excluded?.length)roster.append(form("Restore excluded registration",[select("discordId","Member",data.excluded.map(r=>[r.discordId,r.rsn])),field("reason","Reason","text","",{required:true})],"Restore",v=>act("restore-signup",v)));
  const teams=card("Names and captains",E("div",{class:"og-team-setup-grid"},data.teams.map(t=>{
   const members=data.roster.filter(p=>p.teamId===t.id);
   const captainOpts=[["",members.length?"Select captain":"Assign players first"],...members.map(p=>[p.discordId,p.rsn])];
   return form(E("span",{class:"og-team-title"},teamIcon(t),t.name),[field("name","Team name","text",t.name,{required:true,maxlength:50}),select("captain","Captain",captainOpts,t.captain)],"Save team",v=>act("team",{teamId:t.id,...v}),{help:members.length+" assigned player"+(members.length===1?"":"s")});
  })));
  const ready=Boolean(cfg.startDate)&&data.roster.length>=4&&assigned===data.roster.length&&data.teams.every(t=>data.roster.some(r=>r.teamId===t.id&&r.discordId===t.captain));
  const readiness=E("ul",{class:"og-ready-list"},[[Boolean(cfg.startDate),"Save the start date and confirm event configuration."],[data.roster.length>=4&&assigned===data.roster.length,"At least four verified members synced and assigned."],[data.teams.every(t=>data.roster.some(r=>r.teamId===t.id&&r.discordId===t.captain)),"Give all four teams a captain."]].map(([done,label])=>E("li",{class:done?"done":""},E("span",{},done?"✓":"○"),label)));
  root.append(roster,teams,card("Start the event",readiness,p("Before starting, close registration on the Registration tab and verify identities, settings and special tile locations. The server checks that registration is closed and the saved roster is current."),button("Start event (lock roster)",()=>act("start",{confirmed:true},sandbox?"Start the TEST event? No live data changes.":"Start Iron Odyssey? Confirm that Discord / RSN identities, shard costs, board and teams are verified."),!ready,true)));
 }else if(active()){
  const t=current(),turn=card("Movement controller",p(data.status==="final"?"All 20 rounds completed. Review the final challenge window.":`Round ${data.round}/20 · ${phase()} · ${data.stage==="idle"?"No current turn":t.name}`));
  if(data.pendingHostile)turn.append(warning(`Pending ${data.items.find(i=>i.id===data.pendingHostile.item)?.name}: ${name(data.pendingHostile.from)} → ${name(data.pendingHostile.to)}. Allow the target to respond before resolving.`),button("Resolve hostile item",()=>act("resolve-hostile",{},"Resolve item after response opportunity?"),false,true));
  if(data.status==="active"&&data.stage==="idle")turn.append(form("Begin next scheduled round",[field("reason","Early-start reason (only if needed)")],"Begin round",v=>act("begin-round",v),{primary:true}));
  if(data.stage==="prep")turn.append(p("Captain may activate items before rolling."),form("Movement roll",[field("roll","Wheel result(s), comma separated; blank = server random roll")],"Roll",v=>act("roll",v.roll.trim()?{roll:v.roll.split(",").map(Number)}:{}),{primary:true}));
  if(data.stage==="rolled")turn.append(p("Result: "+(data.turn.roll?.join(" + ")||data.turn.mode)),form("Resolve movement",[field("reason","Early-move override reason (if needed)")],"Move team",v=>act("move",v),{primary:true}));
  if(data.stage==="helm")turn.append(actions(button("Buy Helm · 25 shards",()=>act("helm-choice",{teamId:t.id,buy:true},"Buy and immediately relocate the Helm?"),t.shards<25,true),button("Skip Helm",()=>act("helm-choice",{teamId:t.id,buy:false},"Skip this purchase opportunity?"))));
  if(data.stage==="resolve")turn.append(p(data.turn?.shop?"Shop is open for the current team. Allow the captain to finish purchasing before you end the turn.":"Tile resolved. End the turn to hand movement to the next team."),button("End turn",()=>act("end-turn",{},"End the current turn and close its shop?"),false,true));
  if(data.stage==="idle"&&data.status==="active")turn.append(E("details",{class:"og-advanced"},E("summary",{},"Advanced: correct special tile locations"),form("Relocate Helm",[field("helm","Tile number","number",data.helm+1,{min:2,max:48,required:true}),field("reason","Reason","text","",{required:true})],"Relocate",v=>act("relocate",{helm:v.helm-1,reason:v.reason})),form("Adjust shop locations",[field("shops","Four tile numbers","text",data.shops.map(i=>i+1).join(", "),{required:true}),field("reason","Reason","text","",{required:true})],"Update shops",v=>act("adjust-shops",{shops:v.shops.split(",").map(x=>Number(x.trim())-1),reason:v.reason}))));
  const economy=card("Minigames and staff corrections",form("",[select("teamId","Team",teamOpts(),teamOpts()[0][0]),field("shards","Shard change","number",0),field("helms","Helm change","number",0),field("pool","Prize pool change","number",0),field("reason","Reason","textarea","",{required:true})],"Apply adjustment",v=>act("adjust",v,"Apply this recorded adjustment?")));
  root.append(turn,E("details",{class:"og-card"},E("summary",{},"Advanced: balance corrections and minigames"),economy),card("Proof and challenges",p("Review evidence and update challenge progress in the team dashboard. Shop actions and defensive responses are available in Magical Wares."),actions(button("Team dashboard",()=>{tab="team";render();}),button("Magical Wares",()=>{tab="shop";render();})),p(data.proofs.filter(p=>p.status==="pending").length+" pending evidence item(s).")));
  root.append(E("details",{class:"og-card"},E("summary",{},"Manage participant changes"),
    form("Change captain",[select("discordId","New captain",data.roster.map(p=>[p.discordId,p.rsn+" · "+name(p.teamId)])),field("reason","Reason","text","",{required:true})],"Change captain",v=>act("change-captain",{...v,teamId:data.roster.find(p=>p.discordId===v.discordId)?.teamId})),
    form("Replace participant",[select("discordId","Outgoing member",data.roster.map(p=>[p.discordId,p.rsn+" · "+name(p.teamId)])),field("newDiscordId",sandbox?"Replacement dummy ID (reserve-1)":"Replacement Discord ID","text","",{required:true}),field("newRsn","Replacement RSN","text","",{required:true,maxlength:12}),field("reason","Reason / identity verified","text","",{required:true})],"Replace",v=>act("replace-member",v,"Replace this member and transfer their captain role if applicable?")),
    form("Remove participant",[select("discordId","Member",data.roster.map(p=>[p.discordId,p.rsn+" · "+name(p.teamId)])),field("reason","Reason","text","",{required:true})],"Remove",v=>act("remove-member",v,"Remove this participant? Their existing evidence stays in the record."))));
  if(data.status==="final")root.append(card("Finalize competition",p("Final cutoff: "+date(new Date(Math.max(Date.parse(currentTime(21)),...data.teams.filter(t=>t.challenge?.status==="active").map(t=>Date.parse(t.challenge.deadline)))).toISOString())+". Finish reviewing evidence first."),form("",[select("mvpDiscordId","EHP MVP",data.roster.map(p=>[p.discordId,p.rsn+" · "+name(p.teamId)]),data.roster[0]?.discordId),field("mvpReason","EHP evidence","textarea","",{required:true}),select("spenderTeamId","Big Spenders choice if tied",[["","Select only if tied"],...teamOpts()],""),field("spenderReason","Spender tie reason"),select("suddenDeathWinner","Sudden-death winner if still tied",[["","Select only if tied"],...teamOpts()],""),field("suddenDeathReason","Sudden-death outcome"),field("reason","Early-close reason (only if needed)","text","",{advanced:true})],"Finalize & lock results",v=>act("finalize",v,"Apply both bonuses, settle the last challenges and permanently lock the winner?"),{primary:true,help:"The engine applies MVP and Big Spenders bonuses, then ranks by Helms and remaining shards. A sudden-death winner is used only if those are tied."})));
 }
 root.append(exportControls);
 root.append(card("Challenge library (staff only)",p("Random draws reference these "+data.challengeLibrary.length+" workbook challenges. They are never exposed to the public before assignment."),E("div",{class:"og-challenge-library-grid"},["Easy","Medium","Hard","Epic"].map(d=>E("details",{class:"og-library-group"},E("summary",{},E("i",{class:"odyssey-dot "+d.toLowerCase()}),d+" · "+data.challengeLibrary.filter(c=>c.difficulty===d).length+" challenges"),E("ul",{},data.challengeLibrary.filter(c=>c.difficulty===d).map(c=>E("li",{},c.name))))))));
 return root;
}
if(invalidMode){msg("Invalid test-mode link. Open Test Mode from the admin page.","error");return;}
function showTestLogin(){
 const mode=$("ogMode");
 if(mode){mode.hidden=false;mode.className="og-test-banner";mode.replaceChildren(E("strong",{},"TEST MODE — staff-only rehearsal"),p("Council and Event Moderators can access this isolated rehearsal. If you already have either role, sign out and sign back in through Account."));}
}
if(sandbox){
 showTestLogin();
 const reg=$("ogRegistration");if(reg)reg.hidden=true;
 const back=$("ogBack");if(back)back.hidden=true;
}else{
 const reg=$("ogRegistration");if(reg)reg.addEventListener("click",e=>{e.preventDefault();switchTab("registration");});
}
if(typeof window!=="undefined")window.addEventListener("hashchange",()=>{
 const hash=(location.hash||"").slice(1);
 if(validTabs.includes(hash))switchTab(hash,false);
});
switchTab(tab,false);
load(true);
setInterval(()=>{if(!busy&&!evidenceDraft&&!["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName)&&!document.hidden&&!$("ogProofFile")?.files?.length)load(false,true);},25000);
})();
