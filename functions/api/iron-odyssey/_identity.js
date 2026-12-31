import { getSession,isStaffSession } from "../_auth.js";
import { GameError } from "./_engine.js";
export const normalizeRsn=value=>String(value||"").trim().toLowerCase().replace(/[ _-]+/g," ");
export async function guildMember(env,id){
 if(!env.DISCORD_BOT_TOKEN||!env.DISCORD_GUILD_ID)throw new GameError("Discord membership verification is not configured. Contact staff.",503);
 if(!/^[0-9]{15,22}$/.test(String(id)))return null;
 let response;
 try{response=await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(env.DISCORD_GUILD_ID)}/members/${encodeURIComponent(id)}`,{headers:{Authorization:`Bot ${env.DISCORD_BOT_TOKEN}`}});}catch{throw new GameError("Discord membership verification is unavailable. Try again.",503);}
 if(response.status===404)return null;
 if(!response.ok)throw new GameError("Discord membership verification is unavailable. Try again.",503);
 const member=await response.json();
 if(!Array.isArray(member?.roles))throw new GameError("Invalid Discord membership response.",503);
 return member;
}
export async function verifiedSession(request,env){
 const raw=await getSession(request,env);
 // Existing site sessions continue working elsewhere; Odyssey needs a signed expiry.
 if(!raw||!Number.isFinite(raw.odysseyExpiresAt)||raw.odysseyExpiresAt<=Date.now())return null;
 const member=await guildMember(env,String(raw.id));
 return {...raw,inGuild:Boolean(member),roles:member?.roles||[],nick:member?.nick||raw.nick||"",staff:Boolean(member&&isStaffSession({roles:member.roles}))};
}
export async function verifyWom(env,rsn){
 const headers={"User-Agent":"Ironkin Iron Odyssey signup"};
 if(env.WOM_API_KEY)headers["x-api-key"]=env.WOM_API_KEY;
 const response=await fetch("https://api.wiseoldman.net/v2/groups/12095",{headers});
 if(!response.ok)throw Error("WOM returned "+response.status);
 const group=await response.json();
 if(!Array.isArray(group?.memberships))throw Error("WOM returned invalid membership data");
 const player=group.memberships.map(m=>m?.player).find(p=>p&&[p.displayName,p.username].some(n=>normalizeRsn(n)===normalizeRsn(rsn)));
 return player?String(player.displayName||player.username||rsn).trim():null;
}
export async function verifyReplacement(env,id,rsn){
 if(typeof rsn!=="string"||!/^[A-Za-z0-9 _-]{1,12}$/.test(rsn.trim()))throw new GameError("Enter a valid replacement RSN.");
 const member=await guildMember(env,id);
 if(!member)throw new GameError("Replacement must be in the Ironkin Discord.");
 let verified;try{verified=await verifyWom(env,rsn);}catch{throw new GameError("WOM verification unavailable.",503);}
 if(!verified)throw new GameError("Replacement RSN is not in the clan WOM group.");
 return {discordId:String(id),rsn:verified,timezone:"UTC",captainInterest:false};
}
