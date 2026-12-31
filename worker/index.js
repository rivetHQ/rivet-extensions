const INDEX = "https://cdn.rivet.nullcats.org/index.json";
const LIMITS = { GET: 120, POST: 30 };

const reply = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

const hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");

async function known(id) {
  const res = await fetch(INDEX, { cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error(`index ${res.status}`);
  return (await res.json()).extensions.some((e) => e.id === id);
}

async function limited(req, env, who) {
  const minute = Math.floor(Date.now() / 60000);
  const hit = await env.DB.prepare(
    "INSERT INTO hits VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n",
  ).bind(`${who}:${req.method}:${minute}`, minute + 2).first();
  return hit.n > LIMITS[req.method];
}

async function handle(req, env, who) {
  const url = new URL(req.url);
  if (url.pathname === "/v1/stats") {
    if (req.method !== "GET") return reply(405, { error: "method not allowed" });
    if (await limited(req, env, who)) return reply(429, { error: "slow down" });
    const { results } = await env.DB.prepare("SELECT ext, COUNT(*) AS n FROM installs GROUP BY ext").all();
    return reply(200, { downloads: Object.fromEntries(results.map((r) => [r.ext, r.n])) });
  }
  const m = url.pathname.match(/^\/v1\/ext\/([a-z0-9][a-z0-9._-]{0,79})(\/install)?$/);
  if (!m) return reply(404, { error: "not found" });
  const [, id, action] = m;
  if (req.method !== (action ? "POST" : "GET")) return reply(405, { error: "method not allowed" });
  if (req.headers.has("origin")) return reply(403, { error: "browser requests are not accepted" });

  if (await limited(req, env, who)) return reply(429, { error: "slow down" });

  const raw = req.headers.get("x-rivet-device") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(raw)) return reply(400, { error: "bad device id" });
  if (!(await known(id))) return reply(404, { error: "unknown extension" });
  const device = await hex(raw);

  if (action === "/install") {
    await env.DB.prepare("INSERT OR IGNORE INTO installs VALUES (?1, ?2, ?3)").bind(id, device, Date.now()).run();
  }
  const row = await env.DB.prepare("SELECT COUNT(*) AS downloads FROM installs WHERE ext = ?1").bind(id).first();
  return reply(200, { downloads: row.downloads });
}

export default {
  async fetch(req, env) {
    const who = (await hex(`${env.SALT}:${req.headers.get("cf-connecting-ip")}`)).slice(0, 16);
    let res;
    try {
      if (!env.SALT) throw new Error("SALT is not set");
      res = await handle(req, env, who);
    } catch (err) {
      console.error(err.stack ?? String(err));
      res = reply(500, { error: "server error" });
    }
    console.log(JSON.stringify({
      who, method: req.method, path: new URL(req.url).pathname, status: res.status,
      origin: req.headers.get("origin"), country: req.cf?.country, agent: req.headers.get("user-agent"),
    }));
    return res;
  },
  async scheduled(_event, env) {
    await env.DB.prepare("DELETE FROM hits WHERE expires < ?1").bind(Math.floor(Date.now() / 60000)).run();
  },
};
