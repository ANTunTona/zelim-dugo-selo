const allowedCategories = [
  "Promet",
  "Okoliš",
  "Djeca i mladi",
  "Sport i rekreacija",
  "Kultura",
  "Komunalna infrastruktura",
  "Sigurnost",
  "Ostalo"
];

const VOTER_COOKIE = "__Host-zds-voter";
const VOTER_MAX_AGE = 365 * 24 * 60 * 60;
const encoder = new TextEncoder();
const json = (body, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    try {
      if (request.method !== "GET" && origin && origin !== url.origin) {
        return json({ error: "Zahtjev s druge stranice nije dopušten." }, 403);
      }
      if (url.pathname === "/api/proposals" && request.method === "GET") {
        return await getApprovedProposals(request, env);
      }
      if (url.pathname === "/api/proposals" && request.method === "POST") {
        return await createProposal(request, env);
      }
      if (/^\/api\/proposals\/\d+\/support$/.test(url.pathname) && request.method === "POST") {
        return await supportProposal(request, env, url);
      }
      if (url.pathname === "/api/admin/stats" && request.method === "GET") {
        return await getAdminStats(request, env);
      }
      if (url.pathname === "/api/admin/proposals" && request.method === "GET") {
        return await getAdminProposals(request, env);
      }
      if (/^\/api\/admin\/proposals\/\d+$/.test(url.pathname) && request.method === "PATCH") {
        return await updateProposalStatus(request, env, url);
      }
      if (/^\/api\/admin\/proposals\/\d+$/.test(url.pathname) && request.method === "DELETE") {
        return await deleteProposal(request, env, url);
      }
      return json({ error: "API ruta nije pronađena." }, 404);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      console.error("API error:", error);
      return json({ error: "Dogodila se neočekivana pogreška." }, 500);
    }
  }
};

function safeResponse(body, options = {}) {
  return json(body, options.status || 200);
}

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function readBody(request) {
  const maxBytes = 8192;
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) {
    throw new RequestError("Očekivan je JSON zahtjev.", 415);
  }
  if (Number(request.headers.get("Content-Length")) > maxBytes) {
    throw new RequestError("Zahtjev je prevelik.", 413);
  }
  if (!request.body) throw new RequestError("Nedostaje sadržaj zahtjeva.");
  const chunks = [];
  let length = 0;
  const reader = request.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new RequestError("Zahtjev je prevelik.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new RequestError("Neispravan JSON zahtjev.");
  }
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, "0")).join("");
}

async function voterSignature(value, env) {
  const secret = env.VOTER_SECRET || env.TURNSTILE_SECRET_KEY;
  if (!secret) return null;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode("zds-voter-v1:" + value)));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function readVoter(request, env) {
  const cookie = (request.headers.get("Cookie") || "").split(/;\s*/).find(part => part.startsWith(VOTER_COOKIE + "="));
  const value = cookie?.slice(VOTER_COOKIE.length + 1);
  const match = value?.match(/^([a-f0-9-]{36})\.(\d{10})\.([a-f0-9]{64})$/);
  if (!match || Number(match[2]) <= Math.floor(Date.now() / 1000)) return null;
  const signature = await voterSignature(match[1] + "." + match[2], env);
  return signature && safeEqual(signature, match[3]) ? match[1] : null;
}

async function voterHash(id) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(id)));
}

// Claim a verified challenge once, even if Siteverify accepts a replay
// before its global redemption state has converged. Do not retain raw tokens.
async function claimTurnstileToken(token, env) {
  const hash = await voterHash("turnstile:" + token);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM turnstile_redemptions WHERE expires_at <= ?").bind(now).run();
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO turnstile_redemptions (token_hash, expires_at) VALUES (?, ?)"
  ).bind(hash, now + 900).run();
  return Boolean(result.meta.changes);
}

async function issueVoterCookie(id, env) {
  const value = id + "." + (Math.floor(Date.now() / 1000) + VOTER_MAX_AGE);
  const signature = await voterSignature(value, env);
  return `${VOTER_COOKIE}=${value}.${signature}; Path=/; Max-Age=${VOTER_MAX_AGE}; Secure; HttpOnly; SameSite=Lax`;
}

async function getApprovedProposals(request, env) {
  const voter = await readVoter(request, env);
  const hash = voter ? await voterHash(voter) : "";
  const { results } = await env.DB.prepare(`
    SELECT p.id, p.text, p.description, p.category,
           p.support_count AS support, p.created_at AS createdAt,
           EXISTS(SELECT 1 FROM proposal_supports s
                  WHERE s.proposal_id = p.id AND s.voter_hash = ?) AS supported
    FROM proposals p
    WHERE p.status = 'approved'
    ORDER BY datetime(p.created_at) DESC, p.id DESC
  `).bind(hash).all();
  return json(results.map(row => ({ ...row, supported: Boolean(row.supported) })));
}

async function createProposal(request, env) {
  const body = await readBody(request);

  const text = typeof body.text === "string" ? body.text.trim().replace(/^(\.{3}|…)+/, "").trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";

  const turnstileToken = String(body.turnstileToken || "").trim();

  if (body.rulesAccepted !== true || body.website) {
    return json({ error: "Potvrdi pravila zajednice i pokušaj ponovno." }, 400);
  }

  if (text.length < 12 || text.length > 300) {
    return safeResponse(
      { error: "Prijedlog mora imati između 12 i 300 znakova." },
      { status: 400 }
    );
  }

  if (description.length > 500) {
    return safeResponse(
      { error: "Obrazloženje može imati najviše 500 znakova." },
      { status: 400 }
    );
  }

  if (!allowedCategories.includes(category)) {
    return safeResponse(
      { error: "Odabrana kategorija nije dopuštena." },
      { status: 400 }
    );
  }
    if (!env.TURNSTILE_SECRET_KEY) {
    console.error("TURNSTILE_SECRET_KEY nije konfiguriran.");

    return safeResponse(
      { error: "Slanje prijedloga trenutačno nije dostupno." },
      { status: 503 }
    );
  }

  if (!turnstileToken || turnstileToken.length > 2048) {
    return safeResponse(
      { error: "Sigurnosna provjera nije dovršena." },
      { status: 400 }
    );
  }

  let turnstileResult;

  try {
    turnstileResult = await verifyTurnstileToken(
      turnstileToken,
      env.TURNSTILE_SECRET_KEY
    );
  } catch (error) {
    console.error("Turnstile provjera nije dostupna:", error);

    return safeResponse(
      { error: "Sigurnosna provjera trenutačno nije dostupna." },
      { status: 503 }
    );
  }

  const expectedHostname =
    new URL(request.url).hostname;

  if (
    !turnstileResult.success ||
    turnstileResult.action !== "proposal_submit" ||
    turnstileResult.hostname !== expectedHostname
  ) {
    return safeResponse(
      {
        error:
          "Sigurnosna provjera nije uspjela. Osvježi stranicu i pokušaj ponovno."
      },
      { status: 400 }
    );
  }

  if (!await claimTurnstileToken(turnstileToken, env)) {
    return json({ error: "Sigurnosna provjera već je iskorištena. Pokušaj ponovno." }, 400);
  }

  const result = await env.DB.prepare(`
    INSERT INTO proposals (
      text,
      description,
      category,
      status
    )
    VALUES (?, ?, ?, 'pending')
  `)
    .bind(
      text,
      description || null,
      category
    )
    .run();

  return safeResponse(
    {
      success: true,
      id: result.meta.last_row_id,
      message: "Prijedlog je zaprimljen i čeka moderiranje."
    },
    { status: 201 }
  );
}
  async function verifyTurnstileToken(token, secretKey) {
  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        secret: secretKey,
        response: token
      })
    }
  );

  if (!response.ok) {
    throw new Error(
      `Turnstile Siteverify vratio je status ${response.status}.`
    );
  }

  return response.json();
}

async function supportProposal(request, env, url) {
  const id = Number(url.pathname.split("/")[3]);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return json({ error: "Neispravan ID prijedloga." }, 400);
  }
  if (!env.TURNSTILE_SECRET_KEY) {
    return json({ error: "Podrška trenutačno nije dostupna." }, 503);
  }

  let voter = await readVoter(request, env);
  let cookie;
  if (!voter) {
    if (!request.body) {
      return json({ code: "verification_required", error: "Potrebna je sigurnosna provjera." }, 428);
    }
    const body = await readBody(request);
    const token = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
    if (!token || token.length > 2048) {
      return json({ code: "verification_required", error: "Potrebna je sigurnosna provjera." }, 428);
    }
    let result;
    try {
      result = await verifyTurnstileToken(token, env.TURNSTILE_SECRET_KEY);
    } catch {
      return json({ error: "Sigurnosna provjera trenutačno nije dostupna." }, 503);
    }
    if (!result.success || result.action !== "proposal_support" || result.hostname !== url.hostname) {
      return json({ error: "Sigurnosna provjera nije uspjela. Pokušaj ponovno." }, 400);
    }
    if (!await claimTurnstileToken(token, env)) {
      return json({ error: "Sigurnosna provjera već je iskorištena. Pokušaj ponovno." }, 400);
    }
    voter = crypto.randomUUID();
    cookie = await issueVoterCookie(voter, env);
  }

  const hash = await voterHash(voter);
  // Only approved proposals get votes. The unique key and AFTER INSERT
  // trigger make both deduplication and increment atomic.
  const insert = await env.DB.prepare(`
    INSERT OR IGNORE INTO proposal_supports (proposal_id, voter_hash)
    SELECT id, ? FROM proposals WHERE id = ? AND status = 'approved'
  `).bind(hash, id).run();
  const proposal = await env.DB.prepare(`
    SELECT support_count AS support FROM proposals
    WHERE id = ? AND status = 'approved'
  `).bind(id).first();
  if (!proposal) return json({ error: "Prijedlog nije pronađen ili nije odobren." }, 404);
  return json({
    success: true, id, support: Number(proposal.support || 0),
    supported: true, alreadySupported: !insert.meta.changes
  }, 200, cookie ? { "Set-Cookie": cookie } : {});
}

function isAdminRequest(request, env) {
  return Boolean(env.ADMIN_KEY) && safeEqual(request.headers.get("X-Admin-Key"), env.ADMIN_KEY);
}

async function deleteProposal(request, env, url) {
  if (!isAdminRequest(request, env)) {
    return safeResponse(
      { error: "Neovlašten pristup." },
      { status: 401 }
    );
  }

  const id = Number(url.pathname.split("/").pop());

  if (!Number.isSafeInteger(id) || id <= 0) {
    return safeResponse(
      { error: "Neispravan ID prijedloga." },
      { status: 400 }
    );
  }

  const existing = await env.DB.prepare(`
    SELECT id
    FROM proposals
    WHERE id = ?
  `)
    .bind(id)
    .first();

  if (!existing) {
    return safeResponse(
      { error: "Prijedlog nije pronađen." },
      { status: 404 }
    );
  }

  await env.DB.prepare(`
    DELETE FROM proposals
    WHERE id = ?
  `)
    .bind(id)
    .run();

  return safeResponse({
    success: true,
    id
  });
}
async function getAdminStats(request, env) {
  if (!isAdminRequest(request, env)) {
    return safeResponse(
      { error: "Neovlašten pristup." },
      { status: 401 }
    );
  }

    const [proposalStats, categoryResult] = await Promise.all([
    env.DB.prepare(`
      SELECT
        COUNT(*) AS totalProposals,
        COALESCE(
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END),
          0
        ) AS pendingProposals,
        COALESCE(
          SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END),
          0
        ) AS approvedProposals,
        COALESCE(
          SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END),
          0
        ) AS rejectedProposals,
        COALESCE(SUM(support_count), 0) AS totalSupports,
        AVG(
          CASE
            WHEN moderated_at IS NOT NULL
            THEN (
              julianday(moderated_at) - julianday(created_at)
            ) * 24
          END
        ) AS averageModerationHours
      FROM proposals
    `).first(),

    env.DB.prepare(`
      SELECT
        category,
        COUNT(*) AS total,
        COALESCE(
          SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END),
          0
        ) AS approved,
        COALESCE(SUM(support_count), 0) AS supports
      FROM proposals
      GROUP BY category
      ORDER BY total DESC, category ASC
    `).all()
  ]);

  const totalProposals = Number(
    proposalStats.totalProposals || 0
  );
  const pendingProposals = Number(
    proposalStats.pendingProposals || 0
  );
  const approvedProposals = Number(
    proposalStats.approvedProposals || 0
  );
  const rejectedProposals = Number(
    proposalStats.rejectedProposals || 0
  );
  const totalSupports = Number(
    proposalStats.totalSupports || 0
  );

  const moderatedProposals =
    approvedProposals + rejectedProposals;

  const approvalRate = moderatedProposals > 0
    ? (approvedProposals / moderatedProposals) * 100
    : 0;

  const averageModerationHours =
    proposalStats.averageModerationHours === null
      ? null
      : Number(proposalStats.averageModerationHours);

  return safeResponse({
    totalProposals,
    pendingProposals,
    approvedProposals,
    rejectedProposals,
    totalSupports,
    approvalRate: Number(approvalRate.toFixed(1)),
    averageModerationHours:
      averageModerationHours === null
        ? null
        : Number(averageModerationHours.toFixed(1)),
    byCategory: categoryResult.results.map(row => ({
      category: row.category,
      total: Number(row.total || 0),
      approved: Number(row.approved || 0),
      supports: Number(row.supports || 0)
    }))
  });
}

async function getAdminProposals(request, env) {
  if (!isAdminRequest(request, env)) {
    return safeResponse(
      { error: "Neovlašten pristup." },
      { status: 401 }
    );
  }

  const { results } = await env.DB.prepare(`
    SELECT
      id,
      text,
      description,
      category,
      status,
      support_count AS support,
      created_at AS createdAt,
      moderated_at AS moderatedAt
    FROM proposals
    ORDER BY datetime(created_at) DESC
  `).all();

  return safeResponse(results);
}

async function updateProposalStatus(request, env, url) {
  if (!isAdminRequest(request, env)) {
    return safeResponse(
      { error: "Neovlašten pristup." },
      { status: 401 }
    );
  }

  const id = Number(url.pathname.split("/").pop());

  if (!Number.isSafeInteger(id) || id <= 0) {
    return safeResponse(
      { error: "Neispravan ID prijedloga." },
      { status: 400 }
    );
  }

  const body = await readBody(request);
  const status = String(body.status || "").trim();

  if (!["approved", "rejected"].includes(status)) {
    return safeResponse(
      { error: "Status mora biti approved ili rejected." },
      { status: 400 }
    );
  }

  const existing = await env.DB.prepare(`
    SELECT id
    FROM proposals
    WHERE id = ?
  `)
    .bind(id)
    .first();

  if (!existing) {
    return safeResponse(
      { error: "Prijedlog nije pronađen." },
      { status: 404 }
    );
  }

  await env.DB.prepare(`
    UPDATE proposals
    SET
      status = ?,
      moderated_at = COALESCE(moderated_at, CURRENT_TIMESTAMP)
    WHERE id = ?
  `)
    .bind(status, id)
    .run();

  return safeResponse({
    success: true,
    id,
    status
  });

}
