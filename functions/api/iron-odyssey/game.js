import { GameError } from "./_engine.js";
import { requestScope,requireTestStaff,effectiveContext } from "./_sandbox.js";
import { reply,gameRow,sessionContext,sameOrigin,errorReply,commitAction,viewGame } from "./_storage.js";
export async function onRequestGet({request,env}){
 try{
  const scope=requestScope(request),session=await sessionContext(request,env);requireTestStaff(scope,session);
  const row=await gameRow(env,scope.sandbox);
  return reply(viewGame(row,effectiveContext(scope,session,row.state)));
 }catch(e){return errorReply(e);}
}
export async function onRequestPost({request,env}){
 try{
   if(!sameOrigin(request))throw new GameError("Invalid request origin.",403);
   const scope=requestScope(request,true),session=await sessionContext(request,env);requireTestStaff(scope,session);if(!session.actor)throw new GameError("Sign in as an Ironkin Discord member.",401);
   const body=await request.json().catch(()=>null);if(!body||typeof body!=="object")throw new GameError("Invalid action.");
   if(Boolean(body.testMode)!==scope.sandbox)throw new GameError("Odyssey mode mismatch. Reload the correct dashboard.",409);
   const row=await gameRow(env,scope.sandbox),ctx=effectiveContext(scope,session,row.state);
   if(!ctx.actor)throw new GameError("Public preview is read-only.",403);
   return reply({ok:true,...await commitAction(env,row,body,ctx)});
 }catch(e){return errorReply(e);}
}
