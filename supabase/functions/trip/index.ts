// Every change to the Hawaii Trip tab comes through here. Same family passcode as the collage's "save" function.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MAX_PHOTOS = 1100; // keeps the trip inside the free 1 GB of storage
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TAKEN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// longer text keeps its line breaks
const para = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const when = (v: unknown) => (typeof v === "string" && TAKEN.test(v) && !Number.isNaN(Date.parse(v + "Z")) ? v : null);
const side = (v: unknown) => { const n = Math.round(Number(v)); return n >= 1 && n <= 4096 ? n : null; };
function jpeg(v: unknown, max: number): Uint8Array | null {
  if (typeof v !== "string" || !v || v.length > max) return null;
  try { const b = Uint8Array.from(atob(v), (c) => c.charCodeAt(0)); return b[0] === 0xff && b[1] === 0xd8 ? b : null; } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (!b || typeof b !== "object") return json({ error: "Bad request" }, 400);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: ok, error: pe } = await sb.rpc("check_pass", { p: String(b.pass ?? "").slice(0, 100) });
  if (pe) return json({ error: "Server problem, try again" }, 500);
  if (!ok) { await new Promise((r) => setTimeout(r, 800)); return json({ error: "wrong_passcode" }, 401); }

  if (b.op === "add") {
    const big = jpeg(b.jpeg, 8_000_000), small = jpeg(b.thumb, 1_000_000), w = side(b.w), h = side(b.h), taken = when(b.taken), hash = String(b.hash);
    if (!big || !small || !w || !h || !taken || !/^[0-9a-f]{64}$/.test(hash)) return json({ error: "That photo could not be read" }, 400);
    const { data: twin } = await sb.from("trip_photos").select("id").eq("hash", hash).maybeSingle();
    if (twin) return json({ ok: true, same: true });
    const { count } = await sb.from("trip_photos").select("id", { count: "exact", head: true });
    if ((count ?? 0) >= MAX_PHOTOS) return json({ error: "The trip album is full" }, 400);
    const id = crypto.randomUUID(), store = sb.storage.from("photos"), files = [`trip/${id}.jpg`, `trip/${id}-s.jpg`];
    const opts = { contentType: "image/jpeg", cacheControl: "31536000" };
    const up = await Promise.all([store.upload(files[0], big, opts), store.upload(files[1], small, opts)]);
    const bad = up.find((u) => u.error);
    if (bad) { await store.remove(files); return json({ error: bad.error!.message }, 500); }
    const url = (f: string) => store.getPublicUrl(f).data.publicUrl;
    const { error } = await sb.from("trip_photos").insert({ id, url: url(files[0]), thumb: url(files[1]), w, h, taken, by_name: str(b.by, 40) || null, hash });
    if (error) { await store.remove(files); return error.code === "23505" ? json({ ok: true, same: true }) : json({ error: error.message }, 500); }
    return json({ ok: true, id });
  }

  if (b.op === "edit" || b.op === "remove") {
    const id = String(b.id); if (!UUID.test(id)) return json({ error: "Bad photo" }, 400);
    if (b.op === "remove") {
      const { error } = await sb.from("trip_photos").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      await sb.storage.from("photos").remove([`trip/${id}.jpg`, `trip/${id}-s.jpg`]);
      return json({ ok: true });
    }
    const row: Record<string, unknown> = {};
    // "" (not null) remembers that someone cleared it on purpose, so it is not drafted again
    if (b.caption !== undefined) { row.caption = str(b.caption, 120); row.caption_auto = false; }
    if (typeof b.fav === "boolean") row.fav = b.fav;
    if (b.taken !== undefined) { const t = when(b.taken); if (!t) return json({ error: "Bad date" }, 400); row.taken = t; }
    if (!Object.keys(row).length) return json({ error: "Nothing to change" }, 400);
    const { error } = await sb.from("trip_photos").update(row).eq("id", id);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }

  if (b.op === "settings") {
    const row: Record<string, unknown> = { id: 1 };
    if (b.title !== undefined) row.title = str(b.title, 80) || null;
    if (b.sub !== undefined) row.sub = str(b.sub, 80) || null;
    const { error } = await sb.from("trip_settings").upsert(row);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }
  if (b.op === "story") {
    const key = String(b.key); if (key !== "intro" && !/^\d{4}-\d\d-\d\d$/.test(key)) return json({ error: "Bad day" }, 400);
    const row: Record<string, unknown> = { key };
    if (b.title !== undefined) { row.title = str(b.title, 80); row.title_auto = false; }
    if (b.body !== undefined) { row.body = para(b.body, 2000); row.body_auto = false; }
    if (Object.keys(row).length < 2) return json({ error: "Nothing to change" }, 400);
    const { error } = await sb.from("trip_story").upsert(row);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }
  return json({ error: "Unknown action" }, 400);
});
