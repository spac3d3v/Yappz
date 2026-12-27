const SUPABASE = "https://tkqerrwejkluhhvgeixy.supabase.co";
const PUBLIC_KEY = "sb_publishable_1i31phU-xeEYzg_erXvjXA_bd7Bcury";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
    const authorization = request.headers.get("authorization") || "";
    if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in first." }, 401);
    const user = await fetch(SUPABASE + "/auth/v1/user", { headers: { authorization, apikey: PUBLIC_KEY } });
    if (!user.ok) return reply({ error: "Sign in first." }, 401);
    const res = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + env.TURN_KEY_ID + "/credentials/generate-ice-servers", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.TURN_KEY_API_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 14400 })
    });
    if (!res.ok) return reply({ error: "Relay is unavailable." }, 502);
    return reply(await res.json());
  }
};
