/* Public introduction only: never includes the private challenge library or unrevealed item catalogue. */
(() => {
 "use strict";
 const el=(tag,cls,text)=>{
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
 };
 const section=(title,...children)=>{
  const node=el("section","odyssey-guide-card");
  node.append(el("h3","",title),...children);
  return node;
 };
 const p=text=>el("p","",text);
 const list=(tag,items)=>{
  const node=el(tag,"odyssey-guide-list");
  for(const [title,detail] of items){
   const li=el("li");
   li.append(el("strong","",title),p(detail));node.append(li);
  }
  return node;
 };
 const tile=(type,name,summary,action)=>{
  const row=el("div","odyssey-guide-tile "+type);
  const description=el("div","odyssey-guide-tile-copy");
  description.append(el("strong","",name),p(summary),el("small","",action));
  row.append(el("span","odyssey-guide-tile-icon",type==="helm"?"H":type==="shop"?"S":"•"),description);
  return row;
 };
 function render(){
  const root=el("div","odyssey-guide");
  const objective=el("div","odyssey-guide-objective");
  objective.append(el("strong","","The goal: finish with the most Ironman Helms."),p("A 10-day team board-game adventure for Ironkin. Each team shares its own challenge, shards, Helms and items. You win by collecting Helms, not by travelling the furthest."));
  const stats=el("div","odyssey-guide-stats");
  for(const [value,label] of [["4","Teams"],["48","Looping tiles"],["2","Movement rounds a day"],["25 shards","Cost of 1 Helm"]]){
   const stat=el("div");stat.append(el("strong","",value),el("span","",label));stats.append(stat);
  }
  const grid=el("div","odyssey-guide-grid");
  grid.append(
   section("How a normal round works",
    list("ol",[
     ["Staff moves your team.","All teams start on tile 1. Staff rolls 1–6 spaces (normally) at 8 AM and 8 PM EST (fixed UTC−5). The first normal challenge is assigned after your first movement."],
     ["Resolve the tile.","Only the final ordinary tile gives a challenge, based on its colour. Helm stops along the way and a shop landing work differently (see below)."],
     ["Work on your team's challenge.","Check Team dashboard for the exact task and deadline in your local time. Each team has one active challenge; share the work and submit proof before the cutoff (usually about 12 hours)."],
     ["At the next movement, repeat.","Completed challenges award shards once. For example, failing a Medium challenge means earning none of its 3 shards AND losing 3 from the team balance (limited by available shards unless debt is enabled). Staff can resolve special effects or deadlines."]]
    )),
   section("Know your role",
    list("ul",[
     ["Every member","Join individually. Staff assigns teams after signup closes. Contribute toward the assigned task and submit your own proof on the website (or via Discord if enabled). You do not need to be online at both movement times."],
     ["Team captain","Coordinates the team and handles Helm purchases, shop purchases and item decisions during the relevant turn or item window. Arrange availability with your team."],
     ["Event staff","Handle rolls, movement, challenge assignment and proof approval. The website is the official source of current positions, balances and deadlines."]]
    )),
   section("What each tile actually does",
    tile("challenge","Green / Yellow / Red / Blue — Challenge","Land on one to receive a task. Passing ordinary tiles gives nothing.","Easy +1 · Medium +3 · Hard +5 · Epic +8 shards"),
    tile("helm","Silver — Ironman Helm","Pass over OR land on the current Helm tile to get one purchase opportunity. It costs 25 team shards. The tile moves immediately after a purchase.","One Helm per encounter — not one per square moved."),
    tile("shop","Purple — Magical Wares shop","Land directly on a shop to buy items during that team's shop turn. Passing a shop does not open it, unless a specific item says otherwise.","Buy items while the shop is open and you can afford them. Use non-instant items before movement; instant items only at their specified trigger.")),
   section("Example: your team moves 4 spaces",
    (()=>{const path=el("div","odyssey-guide-path");path.setAttribute("aria-label","Example route: start, ordinary tile, Helm tile, ordinary tile, shop landing");for(const [cls,label] of [["start","Start"],["normal","1"],["helm","2 · H"],["normal","3"],["shop","4 · S"]])path.append(el("span",cls,label));return path;})(),
    p("Imagine the team passes one Helm tile on space 2 and lands on a shop on space 4. You can buy ONE Helm at that encounter for 25 shards, then shop at the landing tile if you have shards left. You do not get four Helm purchases."),
    p("If the purchased Helm relocates onto another tile that your team still crosses during that same move, it creates another purchase opportunity. Landing on a shop or Helm tile does not also give an ordinary challenge.")),
   section("Proof, deadlines & pets",
    list("ul",[
     ["Only new progress counts.","Start after the challenge is assigned. No pre-farming. Take a legitimate timestamped screenshot using the Clan Events plugin."],
     ["Submit before the displayed deadline.","Use Team dashboard → Submit evidence. Enter the timestamp shown on the proof and the amount contributed. Staff approves it directly; no captain endorsement needed."],
     ["A pet is not a free skip.","Only a new pet drop directly associated with the exact active challenge can auto-complete it after staff verification. A pre-owned or unrelated pet does not count."]]
    )),
   section("How the winner is decided",
    list("ul",[
     ["Save shards for Helms.","Shards are team currency earned from challenges and optional staff minigames. Buy Helms to score, or buy strategic items at shops. Shop items can help your team or hinder others; check their individual rules before use."],
     ["Final scoring.","After the last challenge window, staff awards +1 Helm to the MVP’s team (based on efficient hours played) and +1 to the Big Spenders team (highest counted shard spend). Most Helms wins; tied teams compare remaining shards, then a sudden-death minigame if still tied."]]
    ))
  );
  const nav=el("div","odyssey-guide-where");
  nav.append(el("strong","","Where do I go?"),p("Board & standings = positions and scores · Team dashboard = your challenge, deadline and evidence · Magical Wares = item rules, purchases and inventory · How to play & rules = this guide and the official rulebook when revealed."));
  root.append(objective,stats,grid,nav);
  return root;
 }
 globalThis.IronOdysseyGuide=Object.freeze({render});
})();
