import { GameError,initialState,roundTime } from "./_engine.js";

// Staff-only rehearsal. The dummy roster is deliberately independent of real
// signups and Discord IDs. This clock is not an OSRS/Discord/WOM clock.
export const TEST_ROSTER=Array.from({length:8},(_,i)=>({
 discord_id:"demo-"+(i+1),rsn:"Test "+String.fromCharCode(65+Math.floor(i/2))+(i%2+1),timezone:"EST",captain_interest:i%2===0
}));
export function requestScope(request,write=false){
 const url=new URL(request.url),values=url.searchParams.getAll("sandbox"),actors=url.searchParams.getAll("as");
 const sandbox=values.length===1&&values[0]==="1",as=actors[0]||"";
 if(values.length&&!sandbox||actors.length>1||(!sandbox&&actors.length))throw new GameError("Invalid Odyssey mode.",400);
 const header=request.headers.get("X-Odyssey-Mode");
 if(write&&sandbox&&header!=="test"||header!==null&&header!==(sandbox?"test":"live"))throw new GameError("Odyssey mode mismatch. Reload the correct dashboard.",409);
 return {sandbox,as};
}
export function requireTestStaff(scope,ctx){
 if(scope.sandbox&&(!ctx.actor||!ctx.staff))throw new GameError("Iron Odyssey Test Mode is staff only.",403);
}
export function effectiveContext(scope,ctx,state){
 requireTestStaff(scope,ctx);
 if(!scope.sandbox)return ctx;
 const base={...ctx,sandbox:true,operator:ctx.actor};
 if(!scope.as)return base;
 if(scope.as==="public")return {...base,actor:"",staff:false,signedIn:false};
 if(!state.roster.some(p=>p.discordId===scope.as))throw new GameError("Choose a player from the current test roster.",400);
 return {...base,actor:scope.as,staff:false,signedIn:true};
}
export function testClock(state){return state.testClock||null;}
export function freshTestState(now=new Date().toISOString()){
 const s=initialState(),day=new Date(Date.parse(now)-5*3600000).toISOString().slice(0,10);
 s.config.startDate=day;s.config.serpentineExtra=3;s.config.retributionPool=25;
 s.testClock=day+"T13:00:00.000Z";
 s.roster=TEST_ROSTER.map((p,i)=>({discordId:p.discord_id,rsn:p.rsn,timezone:p.timezone,captainInterest:p.captain_interest,teamId:"t"+(Math.floor(i/2)+1)}));
 s.teams.forEach((t,i)=>{t.name="Test Team "+String.fromCharCode(65+i);t.captain=TEST_ROSTER[i*2].discord_id;});
 return s;
}
export function sandboxAction(row,body,ctx){
 if(!["reset-test","advance-test-clock"].includes(body.action))return null;
 if(!row.sandbox||!ctx.sandbox||!ctx.staff)throw new GameError("Test staff only.",403);
 let s,description;
 if(body.action==="reset-test"){
   s=freshTestState();description="Reset TEST event and seeded eight dummy players.";
 }else{
   s=structuredClone(row.state);
   if(!s.testClock||s.status==="complete")throw new GameError("Initialize an unfinished test event first.");
   let next;
   if(body.step==="next")next=Math.max(Date.parse(s.testClock),roundTime(s,Math.min(21,s.round+1)));
   else if(body.step==="hour")next=Date.parse(s.testClock)+3600000;
   else if(body.step==="halfday")next=Date.parse(s.testClock)+43200000;
   else throw new GameError("Choose a test clock action.");
   if(!Number.isFinite(next))throw new GameError("Set the test event date first.");
   delete s.undo;s.testClock=new Date(next).toISOString();description="Advanced TEST clock to "+s.testClock+".";
 }
 const entry={id:body.id,at:s.testClock,actor:ctx.actor,action:body.action,text:description,publicMessage:"",round:s.round,detail:{testOperator:ctx.operator}};
 s.history.push(entry);return {state:s,entry};
}
