import { getSession, isStaffSession } from "../_auth.js";
import { supabaseRest, isUniqueViolation } from "../_supabase.js";

const GROUP_ID = "12095";
const FIELDS = "discord_id,discord_name,rsn,timezone,captain_interest,signed_up_at,updated_at";
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const normalizeRsn = value => String(value || "").trim().toLowerCase().replace(/[ _-]+/g, " ");
const isStaff = session => Boolean(session?.inGuild && isStaffSession(session));

function errorResponse(error) {
  if (isUniqueViolation(error)) return json({ error: "That OSRS username is already registered. Contact staff if you believe this is incorrect." }, 409);
  if (String(error?.message).includes("IRON_ODYSSEY_CLOSED")) return json({ error: "Registration is closed. Contact staff if a change is needed." }, 403);
  console.error("Iron Odyssey registration:", error?.message || error);
  return json({ error: "Registration is temporarily unavailable. Please try again or contact staff." }, 503);
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

function validTimezone(zone) {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(); return true; }
  catch { return false; }
}

async function settings(env) {
  const response = await supabaseRest(env, "iron_odyssey_settings?id=eq.1&select=signup_open");
  const rows = await response.json();
  if (typeof rows?.[0]?.signup_open !== "boolean") throw Error("Iron Odyssey settings missing");
  return rows[0].signup_open;
}

async function roster(env) {
  // PostgREST caps response rows. Read all pages so larger rosters are not silently truncated.
  const entries = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const response = await supabaseRest(env, `iron_odyssey_signups?select=${FIELDS}&order=signed_up_at.asc,discord_id.asc&limit=${pageSize}&offset=${offset}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error("Invalid roster response");
    entries.push(...rows);
    if (rows.length < pageSize) break;
  }
  return entries;
}

export async function onRequestGet({ request, env }) {
  try {
    const session = await getSession(request, env);
    const [signupOpen, entries] = await Promise.all([settings(env), roster(env)]);
    const mine = session ? entries.find(row => row.discord_id === String(session.id)) || null : null;
    const staff = isStaff(session);
    return json({
      signupOpen,
      signedIn: Boolean(session),
      eligible: Boolean(session?.inGuild),
      staff,
      mySignup: mine ? { rsn: mine.rsn, timezone: mine.timezone, captainInterest: mine.captain_interest } : null,
      signups: entries.map(row => ({ rsn: row.rsn })),
      ...(staff ? { staffRoster: entries } : {})
    });
  } catch (error) { return errorResponse(error); }
}

async function verifyWom(env, rsn) {
  const headers = { "User-Agent": "Ironkin Iron Odyssey signup" };
  if (env.WOM_API_KEY) headers["x-api-key"] = env.WOM_API_KEY;
  const response = await fetch(`https://api.wiseoldman.net/v2/groups/${GROUP_ID}`, { headers });
  if (!response.ok) throw Error(`WOM returned ${response.status}`);
  const group = await response.json();
  if (!Array.isArray(group?.memberships)) throw Error("WOM returned invalid membership data");
  const target = normalizeRsn(rsn);
  const player = group.memberships.map(m => m?.player).find(p =>
    p && [p.displayName, p.username].some(name => normalizeRsn(name) === target));
  return player ? String(player.displayName || player.username || rsn).trim() : null;
}

async function changeSignup(env, values) {
  await supabaseRest(env, "rpc/iron_odyssey_change_signup", {
    method: "POST", body: JSON.stringify(values)
  });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  try {
    const session = await getSession(request, env);
    if (!session) return json({ error: "Sign in with Discord to register." }, 401);
    if (!session.inGuild) return json({ error: "You must be in the Ironkin Discord to register." }, 403);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);
    if (body.action === "set-open") {
      if (!isStaff(session)) return json({ error: "Staff only." }, 403);
      if (typeof body.open !== "boolean") return json({ error: "Invalid registration status." }, 400);
      const response = await supabaseRest(env, "iron_odyssey_settings?id=eq.1", {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ signup_open: body.open })
      });
      const rows = await response.json();
      if (rows?.[0]?.signup_open !== body.open) throw Error("Settings were not saved");
      return json({ ok: true });
    }
    if (body.action !== "register") return json({ error: "Invalid action." }, 400);
    if (!await settings(env)) return json({ error: "Registration is closed." }, 403);
    const rsn = typeof body.rsn === "string" ? body.rsn.trim() : "";
    if (!/^[A-Za-z0-9 _-]{1,12}$/.test(rsn) || !/[A-Za-z0-9]/.test(rsn)) return json({ error: "Enter a valid OSRS username (1–12 characters)." }, 400);
    if (!validTimezone(body.timezone)) return json({ error: "Select a valid timezone." }, 400);
    if (typeof body.captainInterest !== "boolean") return json({ error: "Invalid captain preference." }, 400);
    let verified;
    try { verified = await verifyWom(env, rsn); }
    catch (error) {
      console.warn("Iron Odyssey WOM verification failed:", error?.message);
      return json({ error: "Wise Old Man could not verify your account right now. Please try again." }, 502);
    }
    if (!verified) return json({ error: "That RSN was not found in the Ironkin Wise Old Man group. Check the spelling or contact staff." }, 400);
    await changeSignup(env, {
      p_discord_id: String(session.id), p_action: "register",
      p_discord_name: String(session.username || session.nick || session.id),
      p_rsn: verified, p_timezone: body.timezone, p_captain_interest: body.captainInterest
    });
    return json({ ok: true });
  } catch (error) { return errorResponse(error); }
}

export async function onRequestDelete({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  try {
    const session = await getSession(request, env);
    if (!session) return json({ error: "Sign in with Discord first." }, 401);
    // A former member can still remove their own entry while registration is open.
    await changeSignup(env, { p_discord_id: String(session.id), p_action: "withdraw" });
    return json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
