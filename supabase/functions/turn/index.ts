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

  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return reply({ error: "Sign in first." }, 401);

  const id = Deno.env.get("TURN_KEY_ID");
  const secret = Deno.env.get("TURN_KEY_API_TOKEN");
  if (!id || !secret) return reply({ error: "Relay is not set up." }, 503);

  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl: 14400 }),
  });
  if (!res.ok) return reply({ error: "Relay is unavailable." }, 502);
  return reply(await res.json());
});
