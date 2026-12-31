import { supabaseRest } from "../_supabase.js";
import { verifiedSession,verifyReplacement } from "./_identity.js";
import { GameError,normalizeState,reduceGame,teamOf } from "./_engine.js";
import { progressOf } from "./_goals.js";
import { DATA,REWARDS } from "./_data.js";
import { TEST_ROSTER,sandboxAction } from "./_sandbox.js";
export const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function gameRow(env,sandbox=false){
 const table=sandbox?"iron_odyssey_test_game":"iron_odyssey_game";
 const r=await supabaseRest(env,table+"?id=eq.1&select=version,state");
 const rows=await r.json();if(!rows?.[0])throw Error("Iron Odyssey migration missing");
 return {version:Number(rows[0].version),state:normalizeState(rows[0].state),sandbox};
}
export async function getSignupContext(env){
 const settings=await (await supabaseRest(env,"iron_odyssey_settings?id=eq.1&select=signup_open")).json();
 if(typeof settings?.[0]?.signup_open!=="boolean")throw Error("Missing signup settings");
 let roster=[];
 for(let offset=0;;offset+=500){
   const rows=await (await supabaseRest(env,`iron_odyssey_signups?select=discord_id,rsn,timezone,captain_interest,discord_name&order=discord_id.asc&limit=500&offset=${offset}`)).json();
   if(!Array.isArray(rows))throw Error("Invalid signup roster");
   roster.push(...rows);if(rows.length<500)break;
 }
 return {signupOpen:settings[0].signup_open,roster};
}
export const sameOrigin=request=>!request.headers.get("Origin")||request.headers.get("Origin")===new URL(request.url).origin;
export async function sessionContext(request,env){
 const user=await verifiedSession(request,env);return {actor:user?.inGuild?String(user.id):"",staff:Boolean(user?.inGuild&&user.staff),signedIn:Boolean(user)};
}
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validId=id=>typeof id==="string"&&uuidPattern.test(id);
export function errorReply(error){
 if(error instanceof GameError)return reply({error:error.message},error.status);
 if(String(error.message).includes("ODYSSEY_STALE"))return reply({error:"Another action changed the event. Refresh and review before trying again."},409);
 if(String(error.message).includes("ODYSSEY_ROSTER_CHANGED"))return reply({error:"Signup roster changed. Sync the closed roster and review assignments."},409);
 if(String(error.message).includes("ODYSSEY_CLOSE_SIGNUP"))return reply({error:"Close registration before starting the event."},409);
 if(String(error.message).includes("ODYSSEY_ID_CONFLICT"))return reply({error:"Action ID already used."},409);
 console.error("Iron Odyssey operation failed:",error?.message||error);
 return reply({error:"Iron Odyssey is temporarily unavailable. Check the migration or try again."},503);
}
export async function commitAction(env,row,body,ctx,{image=null,mime=null}={}){
 if(Boolean(row.sandbox)!==Boolean(ctx.sandbox))throw new GameError("Odyssey storage mode mismatch.",409);
 if(!validId(body.id))throw new GameError("Invalid action ID.");
 const duplicate=row.state.history.find(h=>h.id===body.id);
 if(duplicate){
   if(duplicate.actor!==ctx.actor)throw new GameError("Action ID already used.",409);
   return {version:row.version,alreadyApplied:true};
 }
 if(body.version!==row.version)throw new GameError("Another action changed the event. Refresh and review before trying again.",409);
 const special=sandboxAction(row,body,ctx);
 if(row.sandbox&&!row.state.testClock&&!special)throw new GameError("Initialize the test event first.");
 const context={...ctx,now:row.sandbox?row.state.testClock:new Date().toISOString(),id:body.id,image,imageType:mime};
 if(["sync-roster","start"].includes(body.action))Object.assign(context,row.sandbox?{signupOpen:false,roster:TEST_ROSTER}:await getSignupContext(env));
 if(body.action==="replace-member"&&ctx.staff){
   if(row.sandbox){
     if(!/^reserve-[1-9][0-9]?$/.test(String(body.newDiscordId))||!body.newRsn)throw new GameError("Use a dummy replacement ID like reserve-1 in Test Mode.");
     context.replacement={discordId:body.newDiscordId,rsn:String(body.newRsn).slice(0,12),timezone:"EST",captainInterest:false};
   }else context.replacement=await verifyReplacement(env,String(body.newDiscordId||""),body.newRsn);
 }
 if(!row.sandbox&&ctx.staff&&body.action==="start"&&body.confirmed!==true)throw new GameError("Confirm the registered identities and event settings before starting.");
 if(image){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(image));context.imageHash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");}
 const {state,entry}=special||reduceGame(row.state,body,context);
 if(row.sandbox)entry.detail={...entry.detail,testOperator:ctx.operator};

 const payload={p_version:row.version,p_id:body.id,p_actor:ctx.actor,p_action:body.action,p_state:state,p_detail:entry,p_message:entry.publicMessage,p_image:image};
 const resp=await supabaseRest(env,row.sandbox?"rpc/iron_odyssey_test_commit":"rpc/iron_odyssey_commit",{method:"POST",body:JSON.stringify(payload)});
 const version=Number(await resp.json());
 if(!Number.isSafeInteger(version)||version<1)throw Error("Invalid commit response");
 return {version,entry:entry.text};
}
export function viewGame(row,ctx){
 const s=row.state,own=teamOf(s,ctx.actor),isStaff=ctx.staff;
 const challengeOwner=id=>s.teams.find(t=>t.challenge?.instanceId===id)?.id||s.challengeHistory.find(c=>c.instanceId===id)?.teamId;
 const visibleProofs=s.proofs.filter(p=>isStaff||own?.id===p.originTeamId);
 const teams=s.teams.map(t=>{
   const detailed=isStaff||own?.id===t.id;
   const active=t.challenge;
   return {id:t.id,name:t.name,position:t.position,shards:t.shards,helms:t.helms,shopSpent:t.shopSpent,helmSpent:t.helmSpent||0,totalSpent:t.shopSpent+(s.config.countHelms===false?0:t.helmSpent||0),
     members:(s.status!=="setup"||isStaff)?s.roster.filter(p=>p.teamId===t.id).map(p=>({rsn:p.rsn,captain:p.discordId===t.captain,...(isStaff?{discordId:p.discordId}: {})})):[],
     challenge:active?(detailed?{...active,contributions:progressOf(s,active)}:{difficulty:active.difficulty,status:active.status,deadline:active.deadline,progress:undefined}):null,
     ...(detailed?{inventory:t.inventory,used:t.used,uses:t.uses,effects:t.effects,prepUsed:t.prepUsed,prepLimit:t.prepLimit,captain:t.captain}: {})
   };
 });
 const revealed=s.publicRules||isStaff;
 return {testMode:Boolean(row.sandbox),...(row.sandbox?{testClock:s.testClock||null,testActor:ctx.staff?"":ctx.actor||"public",testPlayers:s.roster.map(p=>({id:p.discordId,rsn:p.rsn,teamId:p.teamId,captain:s.teams.some(t=>t.captain===p.discordId)}))}:{}),version:row.version,status:s.status,round:s.round,stage:s.stage,order:s.order,turnIndex:s.turnIndex,turn:s.turn,
   teams,me:own?{teamId:own.id,captain:own.captain===ctx.actor}:null,staff:isStaff,signedIn:ctx.signedIn,
   board:DATA.tiles,shops:s.config.shops,helm:s.helm,startDate:s.config.startDate,prizePool:s.prizePool,
   publicRules:s.publicRules,mechanics:revealed?{serpentineExtra:s.config.serpentineExtra,retributionPool:s.config.retributionPool,allowDebt:s.config.allowDebt,countHelms:s.config.countHelms!==false,freezeKeepsChallenge:s.config.freezeKeepsChallenge!==false,gambitCarriesProgress:s.config.gambitCarriesProgress!==false}:null,rules:revealed?DATA.rules:[],items:revealed?DATA.items:[],rewards:REWARDS,
   pendingHostile:s.pendingHostile,proofs:visibleProofs.map(p=>({...p,submittedBy:isStaff?p.submittedBy:undefined,reviewedBy:isStaff?p.reviewedBy:undefined,imageHash:undefined})),
   history:isStaff?s.history:s.history.filter(h=>h.publicMessage).map(h=>({id:h.id,at:h.at,round:h.round,text:h.publicMessage})),
   challengeHistory:isStaff?s.challengeHistory:own?s.challengeHistory.filter(c=>c.teamId===own.id):[],
   teamHistory:own?s.history.filter(h=>h.detail?.teamIds?.includes(own.id)&&h.publicMessage).map(h=>({id:h.id,at:h.at,round:h.round,text:h.publicMessage})):[],
   result:s.result?{winnerId:s.result.winnerId,mvpRsn:s.result.mvpRsn,spenderId:s.result.spenderId,suddenDeath:s.result.suddenDeath,completedAt:s.result.completedAt}:null,
   ...(isStaff?{roster:s.roster,excluded:s.excluded||[],undoAvailable:s.undo?{action:s.undo.action,id:s.undo.id}:null,config:s.config,challengeLibrary:DATA.challenges,resultDetail:s.result}: {})
 };
}
