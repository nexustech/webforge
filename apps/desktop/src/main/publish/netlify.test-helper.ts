// Netlify as main's tests reach it (#2357): its API, signing in with `token`.

/** Rosa's site on Netlify, which the API lists. */
export const ROSAS = "3f8e2a1c-5b6d-4e7f-8a9b-0c1d2e3f4a5b";

/** The site the API makes when asked for a new one. */
export const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

/**
 * Netlify's API as the calls reach it: tickets approved at once and exchanged for `token`, two
 * sites, and a new one. A request without `token` is refused.
 */
export const netlifyApiFor =
  (token: string): typeof fetch =>
  async (input, init) => {
    const { pathname } = new URL(String(input));
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (pathname.endsWith("/oauth/tickets")) return reply(201, { id: "t1", authorized: true });
    if (pathname.endsWith("/oauth/tickets/t1/exchange")) return reply(201, { access_token: token });
    if (new Headers(init?.headers).get("Authorization") !== `Bearer ${token}`)
      return reply(401, {});
    if (pathname.endsWith("/user")) return reply(200, { id: "u1" });
    if (pathname.endsWith("/sites") && init?.method === "POST") {
      const { name } = JSON.parse(String(init.body)) as { name?: string };
      return reply(201, {
        id: OTHER,
        name: name ?? "jolly-bun",
        ssl_url: "https://new.netlify.app",
      });
    }
    if (pathname.endsWith(`/sites/${ROSAS}`)) {
      return reply(200, {
        id: ROSAS,
        name: "rosas-bakery",
        ssl_url: "https://rosas-bakery.netlify.app",
      });
    }
    if (pathname.endsWith("/sites")) {
      return reply(200, [
        { id: ROSAS, name: "rosas-bakery", ssl_url: "https://rosas-bakery.netlify.app" },
        // Not a site a destination could keep: left out.
        { id: "legacy", name: "old" },
      ]);
    }
    return reply(404, {});
  };
