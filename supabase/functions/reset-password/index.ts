// Sets a new password for someone who proves they have their recovery code. No email is sent.
// The browser sends a value derived from the code, never the code itself.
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
  const { username, verifier, password } = body ?? {};
  if ([username, verifier, password].some((v) => typeof v !== "string")) return fail("Fill in every field.");
  if (!/^[0-9a-f]{64}$/.test(verifier) || username.length > 32) return fail("Wrong username or recovery code.");
  if (password.length < 8 || password.length > 72) return fail("Passwords are 8-72 characters.");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const check = await admin.rpc("reset_check", { name: username, verifier, client_ip: ip });
  if (check.error) return fail("Reset is unavailable. Try again soon.", 500);
  if (check.data?.limited) return fail("Too many tries. Wait an hour.", 429);
  if (!check.data?.user) return fail("Wrong username or recovery code.");

  const { error } = await admin.auth.admin.updateUserById(check.data.user, { password });
  if (error) return fail("Couldn't set that password. Try a longer one.");
  return reply({ ok: true });
});
