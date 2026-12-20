// Tiny HTTP server for the demo UI. No framework, no database, testnet only.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  createFundedTestnetAccount,
  getBalanceXlm,
  buildPayout,
  sendPayout,
  explorerAccount,
  HORIZON_URL,
} from "./src/payout.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

function json(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) });
  res.end(payload);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("request body must be JSON");
  }
}

const routes = {
  "GET /api/health": async () => ({ ok: true, horizon: HORIZON_URL }),
  "POST /api/account": async () => {
    const acct = await createFundedTestnetAccount();
    return { ...acct, explorer: explorerAccount(acct.publicKey) };
  },
  "POST /api/balance": async (body) => {
    if (!body.publicKey) throw new Error("publicKey required");
    return { publicKey: body.publicKey, balanceXlm: await getBalanceXlm(body.publicKey) };
  },
  "POST /api/preview": async (body) => {
    if (!body.secret) throw new Error("secret required");
    const built = await buildPayout({
      sourceSecret: body.secret,
      recipientsInput: body.recipients || "",
      memo: body.memo || "",
      assetSpec: body.asset || "XLM",
      dryRun: true,
    });
    return {
      source: built.source,
      recipients: built.recipients.map((r) => ({ address: r.address, amount: r.amount })),
      duplicatesMerged: built.mergedCount,
      totalXlm: built.total,
      balanceXlm: built.balanceXlm,
    };
  },
  "POST /api/send": async (body) => {
    if (!body.secret) throw new Error("secret required");
    const res = await sendPayout({
      sourceSecret: body.secret,
      recipientsInput: body.recipients || "",
      memo: body.memo || "",
      assetSpec: body.asset || "XLM",
    });
    return {
      hash: res.hash,
      ledger: res.ledger,
      successful: res.successful,
      explorer: res.explorer,
      totalXlm: res.total,
      asset: res.asset || "XLM",
      recipients: res.recipients.map((r) => ({ address: r.address, amount: r.amount })),
    };
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    const html = await readFile(join(__dirname, "public", "index.html"));
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(html);
  }
  const key = `${req.method} ${url.pathname}`;
  const handler = routes[key];
  if (!handler) return json(res, 404, { error: "not found" });
  try {
    const body = req.method === "POST" ? await readBody(req) : {};
    json(res, 200, await handler(body));
  } catch (e) {
    json(res, 400, { error: e.message, errors: e.errors || undefined });
  }
});

server.listen(PORT, () => {
  console.log(`stellar-payout demo on http://localhost:${PORT}  (horizon: ${HORIZON_URL})`);
});
