import { guildMember } from "./_identity.js";
import { GameError } from "./_engine.js";
import { reply,gameRow,sessionContext,sameOrigin,errorReply,commitAction,validId } from "./_storage.js";
import { requestScope,requireTestStaff,effectiveContext } from "./_sandbox.js";
import { readEvidenceForm } from "./_evidence.js";

async function secretEqual(a,b){
 if(!a||!b||a.length>512||b.length<32)return false;
 const enc=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);
 const p=new Uint8Array(x),q=new Uint8Array(y);let diff=0;
 for(let i=0;i<p.length;i++)diff|=p[i]^q[i];
 return diff===0;
}
async function uploader(request,env){
 const auth=request.headers.get("Authorization");
 if(auth!==null){
   const secret=String(env.ODYSSEY_BOT_SECRET||"").trim();
   if(!auth.startsWith("Bearer ")||!await secretEqual(auth.slice(7),secret))throw new GameError("Discord proof forwarding is not authorized.",401);
   const actor=String(request.headers.get("X-Odyssey-Discord-ID")||"");
   const guild=String(request.headers.get("X-Odyssey-Guild-ID")||"");
   if(!/^[0-9]{15,22}$/.test(actor)||!guild||guild!==String(env.DISCORD_GUILD_ID||""))throw new GameError("Invalid Discord proof forwarding identity.",403);
   // Only the trusted guild bot can assert a Discord interaction identity.
   // The engine still requires that identity to belong to the active challenge's team.
   if(!await guildMember(env,actor))throw new GameError("Ironkin guild membership is required.",403);
   return {actor,staff:false,signedIn:true,evidenceSource:"discord-upload"};
 }
 if(!sameOrigin(request))throw new GameError("Invalid request origin.",403);
 const ctx=await sessionContext(request,env);
 if(!ctx.actor)throw new GameError("Sign in as an Ironkin Discord member.",401);
 return {...ctx,evidenceSource:"website-upload"};
}
export async function onRequestPost({request,env}){
 try{
   const scope=requestScope(request,true);
   if(scope.sandbox&&request.headers.has("Authorization"))throw new GameError("Test proof requires a staff website session.",403);
   const session=await uploader(request,env);requireTestStaff(scope,session);
   const {fields,image,mime}=await readEvidenceForm(request);
   if(fields.testMode!==(scope.sandbox?"1":""))throw new GameError("Odyssey proof mode mismatch. Reload the correct dashboard.",409);
   if(!validId(fields.id)||!validId(fields.instanceId))throw new GameError("Invalid evidence or challenge ID.");
   // Proof is bound to an immutable challenge instance rather than a mutable screen version.
   // Retry only a database version collision; the reducer checks team, deadline and challenge
   // on every attempt, using the same receipt ID so there is no duplicate write.
   for(let i=0;i<3;i++){
     const row=await gameRow(env,scope.sandbox);
     const ctx=effectiveContext(scope,session,row.state);
     if(!ctx.actor)throw new GameError("Public preview is read-only.",403);
     try{
       const result=await commitAction(env,row,{...fields,action:"submit-proof",version:row.version},ctx,{image,mime});
       return reply({ok:true,...result});
     }catch(e){if(i<2&&String(e.message).includes("ODYSSEY_STALE"))continue;throw e;}
   }
   throw new GameError("Event changed during upload. Please retry.",409);
 }catch(e){return errorReply(e);}
}
