// Shared comment thread for /audits/power-ad-approvals/.
// GET  /api/pd-approvals-comments  -> { comments: [...] } for the whole page
// POST /api/pd-approvals-comments  -> adds one comment
// Comments live in Netlify Blobs (store "pd-approvals"), one blob per comment.
// There is no public delete. Anyone with the page link can read and comment.
import { getStore } from "@netlify/blobs";

const CREATIVES = {
  "1717985816": "2027BP_Last-Years-Plan-Wont-Hit-Next-Years-Goals_ALL_V1S1C109H97",
  "1717975616": "2027BP_Last-Years-Plan-Wont-Hit-Next-Years-Goals_ALL_V2S1C109H97",
  "1718073496": "2027BP_More-Budget-Same-Old-Plan_ALL_V1S1C109H97",
  "1718121486": "2027BP_More-Budget-Same-Old-Plan_ALL_V2S1C109H97",
  "1718150276": "2027BP_Walk-Into-Your-CFOs-Office-With-Full-Confidence_ALL_V1S1C110H97",
  "1718111556": "2027BP_Walk-Into-Your-CFOs-Office-With-Full-Confidence_ALL_V2S1C110H97",
  "1717919706": "2027BP_Will-Your-2027-Plan-Survive-The-CFO_ALL_V1S1C110H97",
  "1717956286": "2027BP_Will-Your-2027-Plan-Survive-The-CFO_ALL_V2S1C110H97",
  "1718034386": "MEAS_Great-ROAS-But-Is-It-Real_ALL_V1S1C111H97",
  "1717939256": "MEAS_Great-ROAS-But-Is-It-Real_ALL_V2S1C111H97",
  "1718014876": "MEAS_Look-Past-What-The-Ad-Platforms-Tell-You_ALL_V1S1C112H97",
  "1718150286": "MEAS_Look-Past-What-The-Ad-Platforms-Tell-You_ALL_V2S1C112H97",
};
const DECISIONS = { approve: "Approve", needs_changes: "Needs changes", "": "" };
const MAX_COMMENT = 2000;
const MAX_NAME = 60;
const MAX_PER_CREATIVE = 200;
const MAX_BODY_BYTES = 8000;
// TEMPORARY cleanup path for end-to-end testing. Removed in the next commit.
const CLEANUP_SHA256 = "2347efa73c013ec23b89bb826540dfdef992a04efc6c6c56d8b380eefa63079c";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });

// Plain text only: drop control characters, collapse odd whitespace. The page escapes on render.
const clean = (s) =>
  String(s ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();

export default async (req) => {
  const store = getStore({ name: "pd-approvals", consistency: "strong" });

  if (req.method === "GET") {
    const { blobs } = await store.list({ prefix: "c/" });
    const rows = await Promise.all(
      blobs.map(async (b) => {
        try {
          return await store.get(b.key, { type: "json" });
        } catch {
          return null;
        }
      })
    );
    const comments = rows
      .filter(Boolean)
      .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
    return json({ comments });
  }

  if (req.method === "POST") {
    const len = Number(req.headers.get("content-length") || 0);
    if (len > MAX_BODY_BYTES) return json({ error: "Too large" }, 413);
    let body;
    try {
      const text = await req.text();
      if (text.length > MAX_BODY_BYTES) return json({ error: "Too large" }, 413);
      body = JSON.parse(text);
    } catch {
      return json({ error: "Bad request" }, 400);
    }
    if (!body || typeof body !== "object") return json({ error: "Bad request" }, 400);

    // Honeypot: bots fill this hidden field. Pretend it worked, store nothing.
    if (body.website) return json({ ok: true });

    const cid = String(body.creative_id ?? "");
    if (!Object.prototype.hasOwnProperty.call(CREATIVES, cid)) {
      return json({ error: "Unknown ad" }, 400);
    }
    const decisionKey = String(body.decision ?? "");
    if (!Object.prototype.hasOwnProperty.call(DECISIONS, decisionKey)) {
      return json({ error: "Pick Approve or Needs changes" }, 400);
    }
    const comment = clean(body.comment);
    const name = clean(body.reviewer_name).replace(/\s+/g, " ");
    if (comment.length > MAX_COMMENT) return json({ error: "Comment is too long (2000 characters max)" }, 400);
    if (name.length > MAX_NAME) return json({ error: "Name is too long (60 characters max)" }, 400);
    if (!decisionKey && !comment) return json({ error: "Pick Approve or Needs changes, or add a comment" }, 400);

    const existing = await store.list({ prefix: `c/${cid}/` });
    if (existing.blobs.length >= MAX_PER_CREATIVE) {
      return json({ error: "This ad has reached its comment limit" }, 429);
    }

    const ts = new Date().toISOString();
    const id = `${ts.replace(/[^0-9]/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
    const rec = {
      id,
      creative_id: cid,
      ad_name: CREATIVES[cid],
      decision: DECISIONS[decisionKey],
      comment,
      reviewer_name: name,
      ts,
    };
    await store.setJSON(`c/${cid}/${id}`, rec);
    return json({ ok: true, comment: rec }, 201);
  }

  if (req.method === "DELETE") {
    const key = req.headers.get("x-cleanup-key") || "";
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))))
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    if (digest !== CLEANUP_SHA256) return json({ error: "Method not allowed" }, 405);
    const id = new URL(req.url).searchParams.get("key") || "";
    if (!/^c\/\d+\/[0-9]+-[0-9a-f]{8}$/.test(id)) return json({ error: "Bad key" }, 400);
    await store.delete(id);
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
};

export const config = { path: "/api/pd-approvals-comments" };
