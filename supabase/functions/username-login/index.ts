import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const { username, password } = await req.json().catch(() => ({}));
  const bad = () => reply({ error: "Invalid login credentials" }, 400);
  if (typeof username !== "string" || typeof password !== "string") return bad();
  if (username.length > 32 || password.length > 128) return bad();

  const url = Deno.env.get("SUPABASE_URL")!;
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, opts);
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const attempt = { name: username, client_ip: ip };
  const { data: allowed } = await admin.rpc("login_allowed", attempt);
  if (allowed === false) return reply({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  const { data: email } = await admin.rpc("email_for_username", { name: username });

  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, opts);
  const { data, error } = await anon.auth.signInWithPassword({
    email: email ?? "nobody@invalid.invalid",
    password,
  });
  if (error || !data.session) {
    return error?.status === 429 ? reply({ error: "Too many attempts. Try again soon." }, 429) : bad();
  }
  await admin.rpc("login_succeeded", attempt);
  return reply({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
});
