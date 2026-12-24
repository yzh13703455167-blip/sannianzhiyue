/** Persistent local account service; never used as a production substitute for Netlify Database. */
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createAccountHandler } from "./account-api.mjs";
await mkdir(".local-data/accounts", { recursive: true });
const database = new PGlite(resolve(".local-data/accounts"));
await database.exec(
  await readFile(
    new URL(
      "../netlify/database/migrations/202611150001_account_system/migration.sql",
      import.meta.url,
    ),
    "utf8",
  ),
);
await database.exec(await readFile(new URL("../netlify/database/migrations/202611160001_phone_recovery/migration.sql", import.meta.url), "utf8"));
const handler = createAccountHandler(database),
  port = Number(process.env.ACCOUNT_PORT ?? 5190);
const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const origin = `http://${req.headers.host}`;
    const request = new Request(origin + req.url, {
      method: req.method,
      headers: req.headers,
      body: ["GET", "HEAD"].includes(req.method)
        ? undefined
        : Buffer.concat(chunks),
      duplex: "half",
    });
    const response = await handler(request, { ip: req.socket.remoteAddress });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end("account service error");
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Local account API: http://127.0.0.1:${port}/api/health`),
);
const close = async () => {
  await new Promise((r) => server.close(r));
  await database.close();
  process.exit(0);
};
process.on("SIGINT", close);
process.on("SIGTERM", close);
