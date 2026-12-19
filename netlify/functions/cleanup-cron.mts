/**
 * Netlify Scheduled Function: replaces the Vercel Cron entry in vercel.json.
 * Calls /api/cron/cleanup daily at 04:00 UTC with the CRON_SECRET bearer token.
 */
export default async () => {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) {
    console.error("cleanup-cron: URL or CRON_SECRET is not set; skipping.");
    return new Response(null, { status: 500 });
  }
  const res = await fetch(`${base}/api/cron/cleanup`, {
    headers: { authorization: `Bearer ${secret}` },
  });
  console.log("cleanup-cron:", res.status, await res.text());
  return new Response(null, { status: res.ok ? 200 : 502 });
};

export const config = { schedule: "0 4 * * *" };
