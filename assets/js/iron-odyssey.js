(() => {
  "use strict";
  if(typeof location!=="undefined"){
    const params=new URLSearchParams(location.search||"");
    if(params.has("sandbox")||params.has("as"))return;
  }
  const $ = id => document.getElementById(id);
  const endpoint = "/api/iron-odyssey/signup";
  const form = $("odysseyForm"), fields = $("odysseyFields"), rsn = $("odysseyRsn"), zone = $("odysseyTimezone"),
    captain = $("odysseyCaptain"), submit = $("odysseySubmit"), withdraw = $("odysseyWithdraw"), roster = $("odysseyRoster"),
    toggle = $("odysseyToggle"), exportButton = $("odysseyExport");
  if(!form)return;
  let state = null, busy = false, pendingRegistration = null;
  const guideDialog = $("odysseyGuideDialog"), guideAck = $("odysseyGuideAck"),
    guideConfirm = $("odysseyGuideConfirm"), guideCancel = $("odysseyGuideCancel"),
    guideContent = $("odysseyGuideContent"), guideTitle = $("odysseyGuideTitle");

  function message(text, kind = "") {
    $("odysseyStatus").textContent = text;
    $("odysseyStatus").className = "odyssey-message" + (kind ? " " + kind : "");
  }
  const defaultZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  function fillZones(selected = defaultZone()) {
    let names = ["UTC", "America/Toronto", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Vancouver", "Europe/London", "Europe/Paris", "Australia/Sydney", "Pacific/Auckland"];
    try { if (Intl.supportedValuesOf) names = ["UTC", ...Intl.supportedValuesOf("timeZone")]; } catch {}
    names = [...new Set([...names, selected])].sort();
    zone.replaceChildren(new Option("Select your timezone", ""));
    for (const name of names) zone.add(new Option(name.replaceAll("_", " "), name));
    zone.value = selected;
  }
  function controls() {
    fields.disabled = busy || !state?.signupOpen || !state?.eligible;
    withdraw.hidden = !state?.mySignup;
    withdraw.disabled = busy || !state?.signupOpen || !state?.mySignup;
    toggle.disabled = busy || !state?.staff;
    exportButton.disabled = busy || !state?.staff || !state?.staffRoster?.length;
  }
  function renderStaff() {
    $("odysseyStaff").hidden = !state.staff;
    const root = $("odysseyStaffRows");
    root.replaceChildren();
    if (!state.staff) return;
    toggle.textContent = state.signupOpen ? "Close registration" : "Reopen registration";
    for (const item of state.staffRoster || []) {
      const row = document.createElement("tr");
      for (const value of [item.rsn, item.discord_name, item.timezone, item.captain_interest ? "Yes" : "No", new Date(item.signed_up_at).toLocaleString()]) {
        const td = document.createElement("td");
        td.textContent = value;
        row.append(td);
      }
      root.append(row);
    }
  }
  function render() {
    const badge = $("odysseyBadge");
    badge.textContent = state.signupOpen ? "Registration open" : "Registration closed";
    badge.className = "odyssey-status-badge " + (state.signupOpen ? "open" : "closed");
    $("odysseyLogin").hidden = state.signedIn;
    $("odysseyRetry").hidden = true;
    const entries = state.signups || [];
    $("odysseyCount").textContent = `${entries.length} registered`;
    roster.replaceChildren();
    for (const entry of entries) {
      const li = document.createElement("li");
      li.textContent = entry.rsn;
      roster.append(li);
    }
    $("odysseyRosterEmpty").hidden = entries.length > 0;
    $("odysseyRosterEmpty").textContent = "No registrations yet.";
    const mine = state.mySignup;
    rsn.value = mine?.rsn || "";
    fillZones(mine?.timezone || defaultZone());
    captain.checked = mine?.captainInterest === true;
    submit.textContent = mine ? "Update registration" : "Review & sign up";
    if (!state.signupOpen) message(mine ? "You're registered. Registration is closed; your entry is locked." : "Registration is closed.", mine ? "success" : "");
    else if (!state.signedIn) message("Sign in with Discord to join the event.");
    else if (!state.eligible) message("You must be a member of the Ironkin Discord to register.", "error");
    else if (mine) message("You're registered! You can update or withdraw your entry until registration closes.", "success");
    else message("Enter your username and timezone, then review the How to Play guide to confirm your signup.");
    renderStaff();
    controls();
  }
  async function request(options = {}) {
    const response = await fetch(endpoint, { cache: "no-store", credentials: "same-origin", ...options });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw Error(result?.error || "Registration is unavailable. Please try again.");
    return result;
  }
  async function load() {
    busy = true; controls();
    try {
      const next = await request();
      if (!Array.isArray(next.signups) || typeof next.signupOpen !== "boolean") throw Error("Registration returned an invalid response.");
      state = next; render(); return true;
    } catch (error) {
      state = null;
      message(error.message, "error");
      $("odysseyRetry").hidden = false;
      $("odysseyLogin").hidden = true;
      $("odysseyBadge").textContent = "Registration unavailable";
      $("odysseyBadge").className = "odyssey-status-badge";
      $("odysseyCount").textContent = "— registered";
      $("odysseyRosterEmpty").hidden = false;
      $("odysseyRosterEmpty").textContent = "Could not load the registration list.";
      roster.replaceChildren();
      $("odysseyStaffRows").replaceChildren();
      return false;
    } finally { busy = false; controls(); }
  }
  async function mutate(options, pending, success, staffAction = false) {
    if (busy || !state) return;
    const status = staffAction ? (text => { $("odysseyStaffStatus").textContent = text; }) : message;
    busy = true; controls(); status(pending);
    try {
      await request(options);
      if (await load()) status(success, "success");
      else status("Change saved, but the roster could not be refreshed. Reload to see your update.", "error");
    } catch (error) {
      status(error.message, "error");
    } finally { busy = false; controls(); }
  }
  const post = body => ({ method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
  function register(payload) {
    return mutate(post(payload), "Verifying your username with Wise Old Man…", "You're signed up for Iron Odyssey! Watch for team assignments after registration closes.");
  }
  function showGuide(payload) {
    if (!globalThis.IronOdysseyGuide || !guideAck || !guideConfirm || !guideCancel || !guideTitle || !guideContent || typeof guideDialog?.showModal !== "function") {
      message("The How to Play guide could not open. Reload the page before signing up.", "error");
      return;
    }
    if (guideDialog.open) return;
    pendingRegistration = payload;
    guideContent.replaceChildren(globalThis.IronOdysseyGuide.render());
    guideAck.checked = false;
    guideConfirm.disabled = true;
    try { guideDialog.showModal(); }
    catch { pendingRegistration = null; message("The How to Play guide could not open. Reload the page before signing up.", "error"); return; }
    guideContent.scrollTop = 0;
    guideTitle.focus();
  }
  function cancelGuide() {
    pendingRegistration = null;
    if (guideDialog?.open) guideDialog.close();
  }
  guideAck?.addEventListener("change", () => { guideConfirm.disabled = !guideAck.checked; });
  guideCancel?.addEventListener("click", cancelGuide);
  guideDialog?.addEventListener("cancel", event => { event.preventDefault(); cancelGuide(); });
  guideConfirm?.addEventListener("click", () => {
    if (!guideAck.checked || !pendingRegistration || !guideDialog.open || busy) return;
    const payload = pendingRegistration;
    cancelGuide();
    if (!state?.signupOpen || !state?.eligible) {
      message("Registration is no longer available. Reload to check its status.", "error");
      return;
    }
    register(payload);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!state?.signupOpen || !state?.eligible || busy) return;
    const payload = {action:"register",rsn:rsn.value.trim(),timezone:zone.value,captainInterest:captain.checked};
    if (state.mySignup) register(payload);
    else showGuide(payload);
  });
  withdraw.addEventListener("click", () => {
    if (!state?.mySignup || !state.signupOpen || busy || !confirm("Withdraw from Iron Odyssey?")) return;
    mutate({ method:"DELETE" }, "Withdrawing…", "Your registration was withdrawn.");
  });
  toggle.addEventListener("click", () => {
    if (!state?.staff || busy) return;
    const open = !state.signupOpen;
    if (!confirm(open ? "Reopen registration and allow signup changes?" : "Close registration and freeze all entries?")) return;
    mutate(post({ action:"set-open", open }), "Saving registration status…", open ? "Registration reopened." : "Registration closed. The roster is frozen.", true);
  });
  function csvCell(value) {
    let text = String(value ?? "");
    // Prevent spreadsheet formula injection in user-controlled fields.
    if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  exportButton.addEventListener("click", () => {
    if (!state?.staff || busy || !state.staffRoster?.length) return;
    const rows = [["RSN","Discord username","Discord ID (text)","Timezone","Captain interest","Registered at (UTC)"],
      ...state.staffRoster.map(x => [x.rsn, x.discord_name, "'" + x.discord_id, x.timezone, x.captain_interest ? "Yes" : "No", x.signed_up_at])];
    const url = URL.createObjectURL(new Blob(["\uFEFF", rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type:"text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "iron-odyssey-signups.csv"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("odysseyRetry").addEventListener("click",event=>{event.preventDefault();if(!busy)load();});
  if(typeof window!=="undefined"){
    window.addEventListener("odyssey:registration",()=>{if(!busy)load();});
  }
  fillZones();
  load();
  if(typeof location==="undefined"||location.pathname!=="/iron-odyssey-game.html")fetch("/api/iron-odyssey/game",{cache:"no-store",credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(g=>{if(g?.startDate) $("odysseyEventDate").textContent="Starts "+g.startDate+" at 8 AM EST";}).catch(()=>{});
})();
