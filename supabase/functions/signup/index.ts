// Creates an account that can be used straight away, without sending any email.
// (Supabase's built-in mail is limited to a couple of messages an hour.)
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => reply({ error }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);

  const body = await req.json().catch(() => null);
  const { email, password, username, dob } = body ?? {};
  const invite = typeof body?.invite === "string" ? body.invite.slice(0, 20) : "";
  if ([email, password, username, dob].some((v) => typeof v !== "string")) return fail("Fill in every field.");
  const name = username.trim().toLowerCase();
  if (!/^[a-z0-9_.]{2,32}$/.test(name)) return fail("Usernames are 2-32 letters, numbers, dots or underscores.");
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email.");
  if (password.length < 8 || password.length > 72) return fail("Passwords are 8-72 characters.");
  const born = new Date(dob);
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 13);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || !(born <= limit)) return fail("You must be at least 13 to sign up.");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Without an email step, this limit is what slows down bots.
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const allowed = await admin.rpc("allow_signup", { client_ip: ip });
  if (allowed.error) return fail("Sign-up is unavailable. Try again soon.", 500);
  if (!allowed.data) return fail("Too many new accounts. Try again in an hour.", 429);

  const code = await admin.rpc("invite_ok", { code: invite });
  if (code.error) return fail("Sign-up is unavailable. Try again soon.", 500);
  if (!code.data) return fail("That invite code isn't valid.");

  const free = await admin.rpc("username_available", { name });
  if (free.error) return fail("Sign-up is unavailable. Try again soon.", 500);
  if (!free.data) return fail("That username is taken.");

  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username: name, dob, invite },
  });
  if (error) {
    return fail(error.code === "email_exists" ? "That email already has an account. Log in instead." : "Couldn't create the account.");
  }
  return reply({ ok: true });
});
