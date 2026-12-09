// Cloudflare Worker: serves the site and the /api endpoints.
// Static files in /public are served automatically; this code only runs for /api/*.
//
// Privacy: this Worker does not store or log what visitors send.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, ai: Boolean(env.AI) });
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
