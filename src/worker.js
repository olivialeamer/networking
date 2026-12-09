// Cloudflare Worker: serves the site and the /api endpoints.
// Static files in /public are served automatically; this code only runs for /api/*.
//
// Privacy: this Worker does not store or log what visitors send. The form
// details (budget, diet, equipment, dislikes; never the visitor's name) are sent
// to Cloudflare Workers AI to make the list, and nothing is kept afterwards.

import { cleanInput, generateList, AiError } from "./generate.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, ai: Boolean(env.AI) });
    }

    if (url.pathname === "/api/generate") {
      if (request.method !== "POST") return json({ error: "Use POST." }, 405);
      return handleGenerate(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleGenerate(request, env) {
  if (!env.AI) return json({ error: "The AI isn't connected on this site yet." }, 503);

  const length = Number(request.headers.get("content-length") || 0);
  if (length > 10_000) return json({ error: "Request too large." }, 413);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "The form details couldn't be read." }, 400);
  }

  const input = cleanInput(body);
  if (input.error) return json({ error: input.error }, 400);

  // Troubleshooting details are only included when asked for with an x-debug header.
  const debug = request.headers.get("x-debug") === "1";

  try {
    const { trace, ...list } = await generateList(env, input.value);
    return json(debug ? { ...list, trace } : list);
  } catch (err) {
    const status = err instanceof AiError ? err.status : 502;
    const message = err instanceof AiError ? err.message : "Something went wrong making the list. Please try again.";
    const trace = err instanceof AiError ? err.trace : [String((err && err.message) || err).slice(0, 300)];
    return json(debug ? { error: message, trace } : { error: message }, status);
  }
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
