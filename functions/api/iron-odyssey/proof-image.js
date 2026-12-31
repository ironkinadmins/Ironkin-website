import { supabaseRest } from "../_supabase.js";
import { teamOf,GameError } from "./_engine.js";
import { requestScope,requireTestStaff,effectiveContext } from "./_sandbox.js";
import { base64ToImage } from "./_evidence.js";
import { sessionContext,gameRow,errorReply,validId } from "./_storage.js";
export async function onRequestGet({request,env}){
 try{
  const scope=requestScope(request),session=await sessionContext(request,env);requireTestStaff(scope,session);if(!session.actor)throw new GameError("Sign in first.",401);
  const id=new URL(request.url).searchParams.get("id");if(!validId(id))throw new GameError("Invalid proof ID.");
  const {state:s}=await gameRow(env,scope.sandbox),ctx=effectiveContext(scope,session,s),proof=s.proofs.find(p=>p.id===id&&["website-upload","discord-upload","plugin"].includes(p.source)),own=teamOf(s,ctx.actor);
  const owner=proof&&(s.teams.find(t=>t.challenge?.instanceId===proof.instanceId)?.id||s.challengeHistory.find(c=>c.instanceId===proof.instanceId)?.teamId);
  if(!proof||(!ctx.staff&&(!own||proof.originTeamId!==own.id)))throw new GameError("Proof not found.",404);
  const rows=await (await supabaseRest(env,`${scope.sandbox?"iron_odyssey_test_proof_images":"iron_odyssey_proof_images"}?id=eq.${id}&select=image_base64`)).json();
  if(!rows?.[0]?.image_base64)throw new GameError("Proof image unavailable.",404);
  const {data,mime}=base64ToImage(rows[0].image_base64);
  return new Response(data,{headers:{"Content-Type":mime,"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'; sandbox"}});
 }catch(e){return errorReply(e);}
}
