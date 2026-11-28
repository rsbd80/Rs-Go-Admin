const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
function b64url(input) {
  return btoa(String.fromCharCode(...new Uint8Array(input)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromB64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
async function sign(payload, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}
async function makeSession(secret) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000, v: 1 })));
  return payload + "." + await sign(payload, secret);
}
async function validSession(token, secret) {
  if (!token || !token.includes(".")) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = await sign(payload, secret);
  if (signature.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < signature.length; i++) diff |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return data.v === 1 && data.exp > Date.now();
  } catch { return false; }
}
function allowedPath(path) {
  if (typeof path !== "string" || path.length > 220 || path.startsWith("/") || path.includes("..")) return false;
  return path === "data/config.json" ||
    path === "data/notifications.json" ||
    path === "data/matches/index.json" ||
    path === "data/channels/index.json" ||
    /^data\/matches\/[a-zA-Z0-9_-]+\.json$/.test(path) ||
    /^data\/channels\/[a-zA-Z0-9_-]+\.json$/.test(path);
}
function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGIN || "https://rslivego.pages.dev").split(",").map(x => x.trim()).filter(Boolean);
  const ok = allowed.includes(origin);
  return {
    "access-control-allow-origin": ok ? origin : "null",
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}
function ghHeaders(env) {
  return { "authorization": `Bearer ${env.GITHUB_TOKEN}`, "accept": "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
}
function repoUrl(env, path) {
  return `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(env.GITHUB_BRANCH || "main")}`;
}
async function githubRead(env, path) {
  const r = await fetch(repoUrl(env, path), { headers: ghHeaders(env) });
  if (r.status === 404) return { exists: false, content: null, sha: null };
  const j = await r.json();
  if (!r.ok) throw new Error(j.message || `GitHub read failed (${r.status})`);
  const raw = (j.content || "").replace(/\n/g, "");
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  return { exists: true, content: new TextDecoder().decode(bytes), sha: j.sha };
}
async function githubWrite(env, path, content, message) {
  const old = await githubRead(env, path);
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const body = { message: message || `Update ${path}`, content: btoa(binary), branch: env.GITHUB_BRANCH || "main" };
  if (old.sha) body.sha = old.sha;
  const r = await fetch(repoUrl(env, path), { method: "PUT", headers: { ...ghHeaders(env), "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message || `GitHub write failed (${r.status})`);
  return { path, sha: j.content?.sha || null, commit: j.commit?.sha || null };
}
async function githubDelete(env, path, message) {
  const old = await githubRead(env, path);
  if (!old.sha) return { deleted: false, missing: true };
  const r = await fetch(repoUrl(env, path), { method: "DELETE", headers: { ...ghHeaders(env), "content-type": "application/json" }, body: JSON.stringify({ message: message || `Delete ${path}`, sha: old.sha, branch: env.GITHUB_BRANCH || "main" }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message || `GitHub delete failed (${r.status})`);
  return { deleted: true, commit: j.commit?.sha || null };
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!cors["access-control-allow-origin"] || cors["access-control-allow-origin"] === "null") return json({ error: "Origin not allowed" }, 403, cors);
    if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
      return json({ error: "Worker secrets/variables are not configured" }, 500, cors);
    }
    if (url.pathname === "/login" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, cors); }
      if (typeof body.password !== "string" || body.password !== env.ADMIN_PASSWORD) return json({ error: "Incorrect password" }, 401, cors);
      return json({ ok: true, token: await makeSession(env.SESSION_SECRET), expiresIn: 28800 }, 200, { ...cors, "cache-control": "no-store" });
    }
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!(await validSession(token, env.SESSION_SECRET))) return json({ error: "Unauthorized. Please login again." }, 401, cors);

    if (url.pathname === "/api/file" && request.method === "GET") {
      const path = url.searchParams.get("path") || "";
      if (!allowedPath(path)) return json({ error: "Path not allowed" }, 400, cors);
      try {
        const result = await githubRead(env, path);
        return json(result, 200, { ...cors, "cache-control": "no-store" });
      } catch (e) { return json({ error: e.message }, 502, cors); }
    }
    if (url.pathname === "/api/file" && request.method === "PUT") {
      let body; try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, cors); }
      if (!allowedPath(body.path) || typeof body.content !== "string" || body.content.length > 900000) return json({ error: "Invalid path/content" }, 400, cors);
      try {
        const result = await githubWrite(env, body.path, body.content, body.message);
        return json({ ok: true, ...result }, 200, cors);
      } catch (e) { return json({ error: e.message }, 502, cors); }
    }
    if (url.pathname === "/api/file" && request.method === "DELETE") {
      let body; try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, cors); }
      if (!allowedPath(body.path) || !/^data\/(matches|channels)\/[a-zA-Z0-9_-]+\.json$/.test(body.path)) return json({ error: "Delete path not allowed" }, 400, cors);
      try {
        const result = await githubDelete(env, body.path, body.message);
        return json({ ok: true, ...result }, 200, cors);
      } catch (e) { return json({ error: e.message }, 502, cors); }
    }
    return json({ error: "Not found" }, 404, cors);
  }
};
