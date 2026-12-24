import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt as nativeScrypt,
  pbkdf2 as nativePbkdf2,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { Buffer } from "node:buffer";
const scrypt = promisify(nativeScrypt);
const pbkdf2 = promisify(nativePbkdf2);
const APPS = new Set(["realm-vocab-trainer", "realm-vocab-trainer-test"]);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const PARAMS = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const COOKIE = (app) =>
  app.endsWith("-test") ? "realm_session_test" : "realm_session";
export function checkUsername(input) {
  const name = typeof input === "string" ? input.trim().normalize("NFKC") : "";
  if (
    [...name].length < 2 ||
    [...name].length > 12 ||
    !/^[\p{L}\p{N}_]+$/u.test(name)
  )
    throw new ApiError(
      400,
      "bad_username",
      "用户名需为2–12个字，只能包含中文、字母、数字或下划线",
    );
  return { name, key: name.toLowerCase() };
}
export function checkPassword(value) {
  if (
    typeof value !== "string" ||
    [...value].length < 8 ||
    [...value].length > 128 ||
    Buffer.byteLength(value) > 512
  )
    throw new ApiError(400, "bad_password", "密码需为8–128个字符");
  return value;
}
export function checkPhone(input) {
  const phone = String(input ?? "").trim().replace(/[\s-]/g, "").replace(/^\+?86(?=1\d{10}$)/, "");
  if (!/^1[3-9]\d{9}$/.test(phone)) throw new ApiError(400, "bad_phone", "请填写11位中国大陆手机号");
  return phone;
}
const recoveryTokenValid = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export async function passwordHash(password) {
  const salt = randomBytes(16),
    key = await pbkdf2(password, salt, 600000, 32, "sha256");
  return `pbkdf2-sha256$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [version, salt, expected] = stored.split("$");
    if (!["scrypt", "pbkdf2-sha256"].includes(version)) return false;
    const value = version === "pbkdf2-sha256" ? await pbkdf2(password, Buffer.from(salt,"base64"), 600000, 32,"sha256") : await scrypt(
        password,
        Buffer.from(salt, "base64"),
        64,
        PARAMS,
      ),
      reference = Buffer.from(expected, "base64");
    return (
      reference.length === value.length && timingSafeEqual(value, reference)
    );
  } catch {
    return false;
  }
}
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const queryRows = async (db, sql, args = []) => {
  const r = await db.query(sql, args);
  return Array.isArray(r) ? r : r.rows;
};
const envelopeValid = (e) =>
  e?.version === 1 &&
  e.iterations === 600000 &&
  typeof e.salt === "string" &&
  Buffer.from(e.salt, "base64").length === 16 &&
  typeof e.iv === "string" &&
  Buffer.from(e.iv, "base64").length === 12 &&
  typeof e.ciphertext === "string" &&
  Buffer.from(e.ciphertext, "base64").length === 40;
// Older postgres.js calls inferred jsonb parameters and encoded JSON text twice.
// Keep existing accounts readable; do not weaken the envelope validation.
export function storedEnvelope(value) {
  let envelope = value;
  for (let i = 0; i < 2 && typeof envelope === "string"; i++) {
    try { envelope = JSON.parse(envelope); }
    catch { break; }
  }
  if (!envelopeValid(envelope))
    throw new ApiError(500, "account_envelope", "账号加密信息格式异常，请联系管理员；请勿重复注册");
  return envelope;
}
const profile = (a) => ({
  id: a.id,
  username: a.username,
  vaultId: a.vault_id,
  keyCheck: a.key_check,
  envelope: storedEnvelope(a.vault_envelope),
  phoneMasked: a.phone ? `${a.phone.slice(0,3)}****${a.phone.slice(-4)}` : null,
  recoveryReady: !!a.recovery_hash,
});
const cookie = (req, app, token, remember, clear = false) =>
  `${COOKIE(app)}=${clear ? "" : token}; Path=/api; HttpOnly; SameSite=Lax${new URL(req.url).protocol === "https:" ? "; Secure" : ""}${clear ? "; Max-Age=0" : remember ? "; Max-Age=2592000" : ""}`;
const tokenOf = (req, app) => {
  const pair = (req.headers.get("cookie") ?? "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(COOKIE(app) + "="));
  return pair?.slice(COOKIE(app).length + 1) ?? "";
};
function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}
const rpcArgs = {
  sync_pull: ["p_vault_id"],
  sync_push: [
    "p_vault_id",
    "p_app",
    "p_key_check",
    "p_iv",
    "p_ciphertext",
    "p_encoding",
    "p_client_updated_at",
    "p_base_revision",
    "p_device",
    "p_size_bytes",
  ],
  study_submit: [
    "p_account_id",
    "p_nickname",
    "p_exp",
    "p_realm",
    "p_week_start",
    "p_week_seconds",
    "p_previous_seconds",
  ],
  study_board: ["p_account_id", "p_scope", "p_metric", "p_limit"],
  study_friends: ["p_account_id"],
  study_friend_action: ["p_account_id", "p_public_id", "p_action", "p_target"],
};
/** The same handler runs as a Netlify Function and against an isolated local Postgres. */
export function createAccountHandler(db, { now = () => Date.now(), schema = "public" } = {}) {
  if (!["public", "realm_private"].includes(schema)) throw new Error("Unsupported account schema");
  const rows = (sql, args) => queryRows(db, sql, args);
  async function limit(bucket, max, seconds) {
    const out = await rows(
      `insert into realm_auth_limits(bucket,hits,expires_at) values($1,1,to_timestamp($2/1000.0)) on conflict(bucket) do update set hits=case when realm_auth_limits.expires_at<to_timestamp($3/1000.0) then 1 else realm_auth_limits.hits+1 end,expires_at=case when realm_auth_limits.expires_at<to_timestamp($3/1000.0) then excluded.expires_at else realm_auth_limits.expires_at end returning hits`,
      [hash(bucket), now() + seconds * 1000, now()],
    );
    if (Number(out[0].hits) > max)
      throw new ApiError(429, "rate_limited", "尝试次数过多，请稍后再试");
  }
  async function current(req, app) {
    const token = tokenOf(req, app);
    if (!/^[a-f0-9]{64}$/.test(token))
      throw new ApiError(401, "login_required", "请先登录账号");
    const out = await rows(
      `select a.*,s.token_hash from realm_sessions s join realm_accounts a on a.id=s.user_id where s.token_hash=$1 and s.expires_at>to_timestamp($2/1000.0) and a.app=$3`,
      [hash(token), now(), app],
    );
    if (!out.length)
      throw new ApiError(401, "session_expired", "登录已过期，请重新登录");
    return out[0];
  }
  return async (req, context = {}) => {
    try {
      const url = new URL(req.url),
        app = req.headers.get("x-realm-app") ?? "realm-vocab-trainer";
      if (!APPS.has(app)) throw new ApiError(400, "bad_app", "应用版本不匹配");
      const path = url.pathname
        .replace(/^\/api\/?/, "")
        .replace(/^\/\.netlify\/functions\/account-api\/?/, "");
      if (req.method === "GET" && path === "health") {
        await rows("select 1");
        return json({ ok: true, service: "realm-netlify-account" });
      }
      if (req.method === "GET" && path === "auth/me")
        return json({ account: profile(await current(req, app)) });
      if (req.method !== "POST")
        throw new ApiError(405, "method", "请求方式不支持");
      const origin = req.headers.get("origin");
      if (
        (origin && origin !== url.origin) ||
        req.headers.get("sec-fetch-site") === "cross-site"
      )
        throw new ApiError(403, "origin", "请从本站页面操作");
      if (
        !(req.headers.get("content-type") ?? "").startsWith("application/json")
      )
        throw new ApiError(415, "content_type", "请求格式应为JSON");
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 8500000)
        throw new ApiError(413, "too_large", "这份存档过大，请先导出备份");
      let b;
      try {
        b = JSON.parse(raw);
      } catch {
        throw new ApiError(400, "bad_json", "请求格式错误");
      }
      if (!b || typeof b !== "object" || Array.isArray(b))
        throw new ApiError(400, "bad_json", "请求格式错误");
      const ip = context.ip ?? "local";
      if (path === "auth/register" || path === "auth/login") {
        const name = checkUsername(b.username),
          password = checkPassword(b.password),
          register = path.endsWith("register");
        await limit(
          `auth-ip:${app}:${ip}`,
          register ? 20 : 60,
          register ? 3600 : 900,
        );
        await limit(`auth-name:${app}:${name.key}`, register ? 10 : 16, 900);
        const token = randomBytes(32).toString("hex"),
          expires =
            now() + (b.remember === false ? 12 * 3600 : 30 * 86400) * 1000;
        let account;
        if (register) {
          const phone = checkPhone(b.phone);
          if (/^\d{11}$/.test(name.key)) throw new ApiError(400, "bad_username", "用户名不能是11位纯数字，请与手机号区分");
          if (!recoveryTokenValid(b.recoveryToken)) throw new ApiError(400, "bad_recovery", "恢复码初始化失败，请刷新重试");
          if (
            !/^[a-f0-9]{40}$/.test(b.vaultId ?? "") ||
            !/^[a-f0-9]{40}$/.test(b.keyCheck ?? "") ||
            !envelopeValid(b.envelope)
          )
            throw new ApiError(
              400,
              "bad_vault",
              "加密存档初始化失败，请刷新重试",
            );
          const stored = await passwordHash(password),
            id = randomUUID();
          try {
            const result = await rows(
              `with created as(insert into realm_accounts(id,app,username,username_key,password_hash,vault_id,key_check,vault_envelope,phone,recovery_hash) values($1,$2,$3,$4,$5,$6,$7,$8::text::jsonb,$11,$12) returning *), board as(insert into vocab_leaderboard(account_id,nickname,nickname_key,exp,realm) select vault_id,username,username_key,0,'斗之气 · 一段' from created where app='realm-vocab-trainer' returning account_id), signed as(insert into realm_sessions(token_hash,user_id,expires_at) select $9,id,to_timestamp($10/1000.0) from created returning user_id) select * from created`,
              [
                id,
                app,
                name.name,
                name.key,
                stored,
                b.vaultId,
                b.keyCheck,
                JSON.stringify(b.envelope),
                hash(token),
                expires,
                phone,
                hash(b.recoveryToken),
              ],
            );
            account = result[0];
          } catch (e) {
            if (e.code === "23505")
              throw new ApiError(
                409,
                "username_taken",
                "用户名或手机号已被注册，请登录原账号",
              );
            throw e;
          }
        } else {
          const found = await rows(
            "select * from realm_accounts where app=$1 and (username_key=$2 or phone=$2)",
            [app, name.key],
          );
          // Unknown users still pay the same scrypt cost. Never reveal which credential failed.
          const stored =
            found[0]?.password_hash ??
            `pbkdf2-sha256$AAAAAAAAAAAAAAAAAAAAAA==$${Buffer.alloc(32).toString("base64")}`;
          const valid = await verifyPassword(password, stored);
          if (found.length !== 1 || !valid)
            throw new ApiError(
              401,
              "invalid_credentials",
              "用户名或密码不正确",
            );
          account = found[0];
          await rows(
            "insert into realm_sessions(token_hash,user_id,expires_at) values($1,$2,to_timestamp($3/1000.0))",
            [hash(token), account.id, expires],
          );
        }
        return json({ account: profile(account) }, 200, {
          "Set-Cookie": cookie(req, app, token, b.remember !== false),
        });
      }
      if (path === "auth/logout") {
        const token = tokenOf(req, app);
        if (token)
          await rows("delete from realm_sessions where token_hash=$1", [
            hash(token),
          ]);
        return json({ ok: true }, 200, {
          "Set-Cookie": cookie(req, app, "", false, true),
        });
      }
      if (path === "auth/recovery" || path === "auth/reset") {
        const identifier = checkUsername(b.username).key;
        await limit(`recover-ip:${app}:${ip}`, 20, 3600);
        await limit(`recover-name:${app}:${identifier}`, 8, 900);
        const found = await rows("select * from realm_accounts where app=$1 and (username_key=$2 or phone=$2)", [app, identifier]);
        const a = found[0];
        const actual = hash(recoveryTokenValid(b.recoveryToken) ? b.recoveryToken : "invalid");
        const expected = a?.recovery_hash ?? "0".repeat(64);
        if (found.length !== 1 || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected)))
          throw new ApiError(401, "invalid_recovery", "账号或恢复码不正确，无法重置密码");
        if (path === "auth/recovery") return json({ account: profile(a) });
        checkPassword(b.newPassword);
        if (!envelopeValid(b.envelope)) throw new ApiError(400, "bad_vault", "存档密钥更新失败");
        const changed = await rows(`with changed as(update realm_accounts set password_hash=$1,vault_envelope=$2::text::jsonb where id=$3 and password_hash=$4 returning id), revoked as(delete from realm_sessions where user_id in(select id from changed) returning user_id) select id from changed`, [await passwordHash(b.newPassword), JSON.stringify(b.envelope), a.id, a.password_hash]);
        if (!changed.length) throw new ApiError(409, "password_changed", "账号已更新，请重试");
        return json({ ok: true }, 200, { "Set-Cookie": cookie(req, app, "", false, true) });
      }
      const account = await current(req, app);
      if (path === "auth/bind-phone") {
        await limit(`bind:${account.id}`, 8, 900);
        if (!(await verifyPassword(checkPassword(b.password), account.password_hash))) throw new ApiError(401, "wrong_password", "密码不正确");
        const phone = checkPhone(b.phone);
        if (!recoveryTokenValid(b.recoveryToken)) throw new ApiError(400, "bad_recovery", "恢复码初始化失败");
        try {
          const changed = await rows("update realm_accounts set phone=$1,recovery_hash=$2 where id=$3 and password_hash=$4 returning *", [phone, hash(b.recoveryToken), account.id, account.password_hash]);
          if (!changed.length) throw new ApiError(409, "password_changed", "密码已更新，请重新登录");
          return json({ account: profile(changed[0]) });
        } catch(e) {
          if(e.code === "23505") throw new ApiError(409, "phone_taken", "该手机号已被其他账号使用");
          throw e;
        }
      }
      if (path === "auth/password") {
        if (b.userId !== account.id || b.vaultId !== account.vault_id)
          throw new ApiError(
            409,
            "account_changed",
            "账号状态已变化，请重新登录后修改密码",
          );
        checkPassword(b.currentPassword);
        checkPassword(b.newPassword);
        if (!envelopeValid(b.envelope))
          throw new ApiError(400, "bad_vault", "密码更新失败，请重试");
        await limit(`password:${account.id}`, 8, 900);
        if (!(await verifyPassword(b.currentPassword, account.password_hash)))
          throw new ApiError(401, "wrong_password", "原密码不正确");
        const stored = await passwordHash(b.newPassword);
        const changed = await rows(
          `with changed as(update realm_accounts set password_hash=$1,vault_envelope=$2::text::jsonb where id=$3 and password_hash=$5 returning id), revoked as(delete from realm_sessions where user_id in(select id from changed) and token_hash<>$4 returning token_hash) select id from changed`,
          [
            stored,
            JSON.stringify(b.envelope),
            account.id,
            account.token_hash,
            account.password_hash,
          ],
        );
        if (!changed.length)
          throw new ApiError(
            409,
            "password_changed",
            "密码已在其他设备更新，请重新登录",
          );
        return json({ ok: true });
      }
      if (path.startsWith("rest/v1/rpc/")) {
        const fn = path.slice("rest/v1/rpc/".length),
          keys = rpcArgs[fn];
        if (!keys) throw new ApiError(404, "not_found", "接口不存在");
        if (
          (b.p_vault_id && b.p_vault_id !== account.vault_id) ||
          (b.p_account_id && b.p_account_id !== account.vault_id) ||
          (b.p_app && b.p_app !== app)
        )
          throw new ApiError(403, "forbidden", "无权访问这个账号");
        if (fn.startsWith("study_") && app.endsWith("-test"))
          throw new ApiError(403, "test_isolated", "测试版不参加正式榜单");
        // The server owns the account identity and username; client input cannot impersonate another user.
        if (keys.includes("p_vault_id")) b.p_vault_id = account.vault_id;
        if (keys.includes("p_account_id")) b.p_account_id = account.vault_id;
        if (fn === "sync_push") {
          b.p_app = app;
          b.p_key_check = account.key_check;
          if (
            typeof b.p_ciphertext !== "string" ||
            b.p_ciphertext.length > 8000000 ||
            typeof b.p_iv !== "string" ||
            !["raw", "gzip"].includes(b.p_encoding)
          )
            throw new ApiError(400, "bad_save", "存档格式不正确");
        }
        if (fn === "study_submit") b.p_nickname = account.username;
        if (
          fn === "study_board" &&
          (!["all", "realm", "friends"].includes(b.p_scope) ||
            !["exp", "week"].includes(b.p_metric))
        )
          throw new ApiError(400, "bad_board", "榜单范围不正确");
        const values = keys.map((k) => b[k] ?? null),
          sql = `select ${schema}.${fn}(${keys.map((k, i) => `${k}=>$${i + 1}`).join(",")}) as result`;
        return json((await rows(sql, values))[0].result);
      }
      throw new ApiError(404, "not_found", "接口不存在");
    } catch (e) {
      if (e instanceof ApiError)
        return json({ error: e.code, message: e.message }, e.status);
      if (["42P01", "42883"].includes(e.code))
        return json(
          {
            error: "database_not_ready",
            message: "云端账号数据库尚未初始化，请联系维护者处理；本机记录已保留",
          },
          503,
        );
      console.error("account-api error", e.code ?? e.name);
      return json(
        { error: "server_error", message: "账号服务暂时不可用，请稍后重试" },
        503,
      );
    }
  };
}
