// Explicit reviewed quantity targets from the workbook. Complex/timed/unique
// requirements use one verified completion; only staff decides proof validity.
const quantities={
 "easy-01":[20,"clues"],"easy-02":[500,"Slayer points"],"easy-03":[5,"uniques"],"easy-04":[3,"drops"],"easy-05":[3,"qualifying drops"],"easy-06":[2000000,"XP"],"easy-07":[3,"uniques"],"easy-08":[500,"permits"],"easy-09":[3,"kills"],"easy-10":[3,"Fire capes"],"easy-11":[25,"uniques"],"easy-12":[5,"completions"],"easy-13":[100,"KC"],"easy-14":[100,"KC"],"easy-16":[100,"KC"],"easy-17":[100,"KC"],"easy-19":[3,"Wind Motes"],
 "medium-01":[3,"uniques"],"medium-05":[3,"qualifying drops"],"medium-06":[3,"Antler Guards"],"medium-08":[3,"Black Masks"],"medium-09":[25,"kills"],"medium-10":[3,"weapons"],"medium-12":[5,"completions"],"medium-13":[3,"heads"],"medium-14":[3,"rings"],"medium-15":[3,"skins"],"medium-16":[3,"uniques"],"medium-17":[5,"Granite Mauls"],"medium-18":[100,"KC"],
 "hard-02":[150,"shards"],"hard-08":[200000,"Sailing XP"],"hard-11":[20,"achievements"],"hard-12":[5,"completions"],"hard-13":[10,"LMS points"],"hard-14":[3,"fangs"],"hard-16":[500,"qualifying KC"],"hard-17":[50,"KC"],
 "epic-09":[50,"kills"],"epic-12":[5,"archives"],"epic-16":[3,"qualifying kills"],"epic-17":[5000000,"XP"]
};
export function challengeGoal(c){
 const [target,unit]=quantities[c?.challengeId]||[1,"completion"];
 return c?.goal&&Number.isSafeInteger(c.goal.target)&&c.goal.target>0?c.goal:{target,unit};
}
export function progressOf(state,c){
 const goal=challengeGoal(c),proofs=state.proofs.filter(p=>p.instanceId===c?.instanceId);
 const approved=proofs.filter(p=>p.status==="approved").reduce((n,p)=>n+(p.approvedQuantity??p.quantity??1),0);
 const pending=proofs.filter(p=>p.status==="pending").reduce((n,p)=>n+(p.quantity??1),0);
 return {...goal,approved,pending};
}
