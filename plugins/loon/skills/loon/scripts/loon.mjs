#!/usr/bin/env -S node --disable-warning=ExperimentalWarning

// src/cli.ts
import { createHash } from "node:crypto";
import { readFileSync as readFileSync2 } from "node:fs";
import { hostname as osHostname, tmpdir as tmpdir2 } from "node:os";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

// src/client.ts
var LoonApiError = class extends Error {
  kind;
  status;
  body;
  errors;
  constructor(message, kind, status, body, errors = []) {
    super(message);
    this.name = "LoonApiError";
    this.kind = kind;
    this.status = status;
    this.body = body;
    this.errors = errors;
  }
};
function kindForStatus(status) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 422) return "validation";
  if (status === 429) return "rate_limited";
  return "http";
}
function stringList(value) {
  if (Array.isArray(value)) return value.map((v) => typeof v === "string" ? v : JSON.stringify(v));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(
      ([field, msgs]) => (Array.isArray(msgs) ? msgs : [msgs]).map((m) => `${field} ${String(m)}`)
    );
  }
  return typeof value === "string" ? [value] : [];
}
function errorFromResponse(status, body) {
  const kind = kindForStatus(status);
  const obj = body && typeof body === "object" ? body : {};
  const errors = stringList(obj.errors);
  const detail = typeof obj.error === "string" && obj.error || typeof obj.message === "string" && obj.message || errors[0] || (typeof body === "string" && body.trim() ? body.trim().slice(0, 200) : "");
  const message = `HTTP ${status}${detail ? `: ${detail}` : ""}`;
  return new LoonApiError(message, kind, status, body, errors);
}
function buildUrl(baseUrl, path, query) {
  const base = baseUrl.replace(/\/+$/, "");
  const rel = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(base + rel);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === void 0 || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(`${key}[]`, String(v));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}
var LoonClient = class {
  baseUrl;
  token;
  fetchImpl;
  userAgent;
  constructor({ baseUrl, token = null, fetch: fetchImpl, userAgent = "loon-cli" }) {
    this.baseUrl = baseUrl;
    this.token = token;
    this.fetchImpl = fetchImpl ?? globalThis.fetch;
    this.userAgent = userAgent;
  }
  /** Performs a request and returns the parsed JSON body (null when empty). */
  async request(method, path, options = {}) {
    const url = buildUrl(this.baseUrl, path, options.query);
    const headers = {
      Accept: "application/json",
      "User-Agent": this.userAgent
    };
    const token = options.token === void 0 ? this.token : options.token;
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (options.body !== void 0) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await this.fetchImpl(url, { method, headers, body: payload });
    } catch (error) {
      const reason = error instanceof Error ? error.cause instanceof Error ? error.cause.message : error.message : String(error);
      throw new LoonApiError(`Cannot reach ${this.baseUrl}: ${reason}`, "network", null, null);
    }
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (!response.ok) throw errorFromResponse(response.status, body);
    return body;
  }
  get(path, query) {
    return this.request("GET", path, { query });
  }
  post(path, body) {
    return this.request("POST", path, { body });
  }
  patch(path, body) {
    return this.request("PATCH", path, { body });
  }
  delete(path) {
    return this.request("DELETE", path);
  }
};

// src/config.ts
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
var ENVIRONMENTS = {
  prod: "https://api.loonapp.fr/api",
  local: "http://localhost:3000/api"
};
var WEB_ORIGINS = {
  prod: "https://app.loonapp.fr",
  local: "http://localhost:5173"
};
var DEFAULT_ENV = "prod";
function isEnvName(value) {
  return Object.prototype.hasOwnProperty.call(ENVIRONMENTS, value);
}
function resolveEnv(flag, env) {
  const value = (flag ?? env.LOON_ENV ?? DEFAULT_ENV).trim();
  if (!isEnvName(value)) {
    throw new Error(`Unknown environment "${value}" (expected: ${Object.keys(ENVIRONMENTS).join(", ")})`);
  }
  return value;
}
function baseUrlFor(envName) {
  return ENVIRONMENTS[envName];
}
function defaultConfigPath(env) {
  if (env.LOON_CONFIG) return env.LOON_CONFIG;
  const root = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(root, "loon", "config.json");
}
function readConfig(path) {
  if (!existsSync(path)) return { envs: {} };
  const raw = readFileSync(path, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Config file ${path} is not valid JSON`);
  }
  const envs = parsed?.envs;
  return { envs: envs && typeof envs === "object" ? envs : {} };
}
function writeConfig(path, config) {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(config, null, 2)}
`, { mode: 384 });
  chmodSync(tmp, 384);
  renameSync(tmp, path);
  chmodSync(path, 384);
}
function getEnvConfig(config, envName) {
  return config.envs[envName] ?? {};
}
function updateEnvConfig(path, envName, patch) {
  const config = readConfig(path);
  if (patch === null) {
    delete config.envs[envName];
  } else {
    const next = { ...getEnvConfig(config, envName), ...patch };
    for (const key of Object.keys(next)) {
      if (next[key] === void 0) delete next[key];
    }
    config.envs[envName] = next;
  }
  writeConfig(path, config);
  return config;
}

// src/compose.ts
var PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
function renderTemplate(template, context) {
  return template.replace(PLACEHOLDER, (_, key) => context[key] ?? `{{${key}}}`);
}
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function renderHtmlTemplate(html, context) {
  return html.replace(PLACEHOLDER, (_, key) => {
    const value = context[key];
    return value === void 0 ? `{{${key}}}` : escapeHtml(value);
  });
}
var LANGUAGE_TO_LOCALE = {
  fr: "fr-FR",
  en: "en-US",
  de: "de-DE",
  es: "es-ES",
  pt: "pt-PT",
  nl: "nl-NL",
  it: "it-IT"
};
function languageToLocale(lang) {
  return lang && LANGUAGE_TO_LOCALE[lang] || "fr-FR";
}
function formatDateForLocale(dateStr, lang) {
  return new Date(dateStr).toLocaleDateString(languageToLocale(lang), {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}
function formatFestivalDateRange(start, end, lang) {
  if (!start) return "";
  const startStr = formatDateForLocale(start, lang);
  if (!end || end === start) return startStr;
  return `${startStr} \u2013 ${formatDateForLocale(end, lang)}`;
}
function buildTemplateContext(target, group = {}, extra = {}) {
  const ctx = {
    band_name: group.name ?? "",
    epk_url: group.epkUrl ?? "",
    ...extra
  };
  switch (target.kind) {
    case "contact": {
      const c = target.contact;
      ctx.recipient_name = c.name ?? "";
      ctx.contact_name = c.name ?? "";
      ctx.contact_first_name = c.first_name ?? "";
      ctx.contact_last_name = c.last_name ?? "";
      ctx.contact_role = c.role ?? "";
      ctx.contact_email = c.email ?? "";
      break;
    }
    case "festival": {
      const f = target.festival;
      ctx.recipient_name = f.name;
      ctx.festival_name = f.name;
      ctx.festival_city = f.city ?? "";
      ctx.festival_country = f.country ?? "";
      if (target.edition) {
        const lang = f.language;
        ctx.festival_year = String(target.edition.year);
        ctx.festival_dates = formatFestivalDateRange(target.edition.start_date, target.edition.end_date, lang);
        ctx.festival_deadline = target.edition.application_deadline ? formatDateForLocale(target.edition.application_deadline, lang) : "";
      }
      break;
    }
    case "venue": {
      const v = target.venue;
      ctx.recipient_name = v.name;
      ctx.venue_name = v.name;
      ctx.venue_city = v.city ?? "";
      ctx.venue_country = v.country ?? "";
      ctx.venue_capacity = v.capacity != null ? String(v.capacity) : "";
      break;
    }
    case "organization": {
      const o = target.organization;
      ctx.recipient_name = o.name;
      ctx.organization_name = o.name;
      ctx.organization_city = o.city ?? "";
      ctx.organization_country = o.country ?? "";
      ctx.organization_type = (o.organization_type ?? o.type ?? "").toString();
      break;
    }
  }
  return ctx;
}
function decodeEntities(text) {
  return text.replace(/&nbsp;|&#160;|&#xa0;/gi, "\xA0").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, code) => Number(code) > 1114111 ? "\uFFFD" : String.fromCodePoint(Number(code))).replace(/&amp;/g, "&");
}
function stripTags(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, "");
}
function htmlIsBlank(html) {
  if (!html) return true;
  if (/<img\b/i.test(html)) return false;
  return decodeEntities(stripTags(html)).trim() === "";
}
function plainTextToHtml(text) {
  if (!text) return "";
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}
function htmlToPlainText(html) {
  if (!html) return "";
  const attr = (tag, name) => {
    const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
    return decodeEntities(match ? match[2] ?? match[3] ?? match[4] ?? "" : "").trim();
  };
  const text = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, inner) => {
    const href = attr(`<a ${attrs}>`, "href");
    if (!href) return inner;
    const label = decodeEntities(stripTags(inner)).trim();
    return !label || label === href ? href : `${label} (${href})`;
  }).replace(/<img\b[^>]*>/gi, (tag) => {
    const alt = attr(tag, "alt");
    return alt ? `[image: ${alt}]` : "[image]";
  }).replace(/<br\b[^>]*>/gi, "\n").replace(/<\/(p|div|h1|h2|h3|li|blockquote)>/gi, (close) => `${close}

`);
  return decodeEntities(stripTags(text)).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
var CONTENTLESS_HTML_REGEX = /^(?:\s*<p\b[^>]*>(?:\s|&nbsp;|&#160;|<br\b[^>]*>)*<\/p>)*\s*$/i;
function appendSignature(body, signature, mode) {
  if (mode === "html") {
    const inner2 = (signature.body_html ?? "").trim();
    if (!inner2) return body;
    const block2 = `<div data-signature="true" style="margin-top: 1em">${inner2}</div>`;
    const base2 = body.trim();
    return CONTENTLESS_HTML_REGEX.test(base2) ? `<p></p>${block2}` : `${base2}${block2}`;
  }
  const inner = (signature.body_text ?? "").trim();
  if (!inner) return body;
  const block = `-- 
${inner}`;
  const base = body.replace(/\s+$/, "");
  return base ? `${base}

${block}` : block;
}
function unresolvedVariables(...texts) {
  const names = [];
  for (const text of texts) {
    for (const match of (text ?? "").matchAll(PLACEHOLDER)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
  }
  return names;
}
function targetRecord(target) {
  const record = target.kind === "contact" ? target.contact : target.kind === "festival" ? target.festival : target.kind === "venue" ? target.venue : target.organization;
  return { id: record.id, name: record.name ?? null, email: record.email ?? null };
}
function composeMail(input) {
  const { template, target, signature, mailbox, overrides = {}, vars = {} } = input;
  const context = { ...buildTemplateContext(target, input.group), ...vars };
  const subject = renderTemplate(overrides.subject ?? template.subject_template ?? "", context);
  let renderedHtml;
  let renderedPlain;
  if (overrides.html !== void 0) {
    renderedHtml = renderHtmlTemplate(overrides.html, context);
    renderedPlain = htmlToPlainText(renderedHtml);
  } else {
    const hasHtmlSource = typeof template.body_template_html === "string" && !htmlIsBlank(template.body_template_html);
    const sourceHtml = hasHtmlSource ? template.body_template_html : plainTextToHtml(template.body_template ?? "");
    renderedHtml = renderHtmlTemplate(sourceHtml, context);
    renderedPlain = renderTemplate(template.body_template ?? "", context) || htmlToPlainText(renderedHtml);
  }
  const bodyHtml = signature ? appendSignature(renderedHtml, signature, "html") : renderedHtml;
  const bodyText = signature ? appendSignature(renderedPlain, signature, "plain") : renderedPlain;
  const record = targetRecord(target);
  return {
    from: mailbox?.email_address ?? null,
    to: overrides.to ?? record.email,
    subject,
    body_html: bodyHtml,
    body_text: bodyText,
    unresolved: unresolvedVariables(subject, bodyHtml, bodyText),
    mailbox_id: mailbox?.id ?? null,
    template: { id: template.id, name: template.name },
    signature: signature ? { id: signature.id, name: signature.name ?? null } : null,
    target: { kind: target.kind, id: record.id, name: record.name }
  };
}
var SIGNATURE_OPEN = /<div\b[^>]*\bdata-signature\s*=\s*(?:"true"|'true'|true\b)[^>]*>/gi;
function lastSignatureOpen(html) {
  let last = null;
  SIGNATURE_OPEN.lastIndex = 0;
  for (let match = SIGNATURE_OPEN.exec(html); match; match = SIGNATURE_OPEN.exec(html)) last = match;
  return last;
}
function signatureBlock(html) {
  const open = lastSignatureOpen(html);
  if (!open) return null;
  const innerStart = open.index + open[0].length;
  const tags = /<div\b[^>]*>|<\/div\s*>/gi;
  tags.lastIndex = innerStart;
  let depth = 1;
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    depth += tag[0][1] === "/" ? -1 : 1;
    if (depth === 0) return { start: open.index, innerStart, innerEnd: tag.index, end: tag.index + tag[0].length };
  }
  return { start: open.index, innerStart, innerEnd: html.length, end: html.length };
}
function lockSignatureBlock(html) {
  const open = lastSignatureOpen(html);
  if (!open) return html;
  const tag = open[0].replace(/^<div\b/i, '<div contenteditable="false" data-loon-locked="true"');
  return `${html.slice(0, open.index)}${tag}${html.slice(open.index + open[0].length)}`;
}
function stripSignatureBlock(html) {
  const block = signatureBlock(html);
  if (!block) return html;
  return `${html.slice(0, block.start)}${html.slice(block.end)}`.trim();
}
function plainMirror(html) {
  const block = signatureBlock(html);
  if (!block) return htmlToPlainText(html);
  const body = htmlToPlainText(`${html.slice(0, block.start)}${html.slice(block.end)}`);
  const signature = htmlToPlainText(html.slice(block.innerStart, block.innerEnd));
  if (!signature) return body;
  return body ? `${body}

-- 
${signature}` : `-- 
${signature}`;
}
function applyEdit(mail, edit) {
  const subject = edit.subject ?? mail.subject;
  const html = edit.html.trim();
  const bodyText = plainMirror(html);
  return {
    ...mail,
    subject,
    body_html: html,
    body_text: bodyText,
    unresolved: unresolvedVariables(subject, html, bodyText)
  };
}

// src/login-server.ts
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
var LOGIN_TIMEOUT_MS = 10 * 60 * 1e3;
var DONE_LINGER_MS = 10 * 1e3;
var TOKEN_PREFIX = "loon_pat_";
var CALLBACK_PATH = "/cb";
var DONE_PATH = "/cb/done";
function newLoginState() {
  return randomBytes(24).toString("base64url");
}
function page(title, message) {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:90vh;align-items:center;justify-content:center;color:#1f2937}main{max-width:28rem;text-align:center}h1{font-size:1.4rem}</style>
</head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`;
}
var PAGES = {
  token: page("Connect\xE9 \xE0 Loon", "Le CLI Loon est connect\xE9. Tu peux fermer cet onglet et revenir \xE0 Claude."),
  denied: page("Connexion refus\xE9e", "Rien n\u2019a \xE9t\xE9 cr\xE9\xE9. Tu peux fermer cet onglet.")
};
function sendHtml(res, status, html) {
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) return resolve();
    res.once("close", () => resolve());
    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(html, () => resolve());
  });
}
function redirectDone(res, kind) {
  return new Promise((resolve) => {
    res.once("close", () => resolve());
    res.writeHead(303, { Location: `${DONE_PATH}?${kind === "token" ? "ok" : "denied"}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    res.end(() => resolve());
  });
}
var startLoginCallback = async (options) => {
  const host = options.host ?? "127.0.0.1";
  const setTimer = options.setTimer ?? ((fn, ms) => {
    const handle2 = setTimeout(fn, ms);
    return () => clearTimeout(handle2);
  });
  let settle;
  const result = new Promise((resolve) => {
    settle = resolve;
  });
  let done = false;
  let finalKind = null;
  let cancelTimer = () => void 0;
  let stopped = false;
  let lingerTimer;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (lingerTimer) clearTimeout(lingerTimer);
    server.close();
    server.closeAllConnections();
  };
  const claim = (kind) => {
    done = true;
    finalKind = kind;
    cancelTimer();
  };
  const finish = (outcome) => {
    if (outcome.action === "timeout") {
      if (done) return;
      done = true;
      cancelTimer();
      settle(outcome);
      stop();
      return;
    }
    settle(outcome);
    lingerTimer = setTimeout(stop, DONE_LINGER_MS);
    lingerTimer.unref();
  };
  const handle = async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method !== "GET") return sendHtml(res, 404, page("Introuvable", ""));
    if (url.pathname === DONE_PATH) {
      const kind = finalKind === "token" && url.search === "?ok" ? "token" : finalKind === "denied" && url.search === "?denied" ? "denied" : null;
      if (!kind) return sendHtml(res, 404, page("Introuvable", ""));
      await sendHtml(res, 200, PAGES[kind]);
      stop();
      return;
    }
    if (url.pathname !== CALLBACK_PATH) return sendHtml(res, 404, page("Introuvable", ""));
    if (done) return sendHtml(res, 410, page("Session termin\xE9e", "Relance la connexion depuis Claude ou le terminal."));
    const params = url.searchParams;
    if (params.get("state") !== options.state) {
      return sendHtml(res, 400, page("Lien invalide", "Ce lien ne correspond pas \xE0 la connexion en cours."));
    }
    if (params.get("error")) {
      claim("denied");
      await redirectDone(res, "denied");
      finish({ action: "denied" });
      return;
    }
    const token = params.get("token") ?? "";
    if (!token.startsWith(TOKEN_PREFIX) || token.length <= TOKEN_PREFIX.length) {
      return sendHtml(res, 400, page("Lien invalide", "Aucun jeton Loon re\xE7u."));
    }
    const rawId = params.get("token_id");
    const tokenId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : void 0;
    claim("token");
    await redirectDone(res, "token");
    finish({ action: "token", token, tokenId });
  };
  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) void sendHtml(res, 500, page("Erreur", ""));
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port } = server.address();
  cancelTimer = setTimer(() => finish({ action: "timeout" }), options.timeoutMs ?? LOGIN_TIMEOUT_MS);
  return {
    callbackUrl: `http://${host}:${port}${CALLBACK_PATH}`,
    deadline: Date.now() + (options.timeoutMs ?? LOGIN_TIMEOUT_MS),
    result,
    close: () => {
      finish({ action: "timeout" });
      stop();
    }
  };
};

// src/edit-server.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { createServer as createServer2 } from "node:http";
var EDIT_TIMEOUT_MS = 30 * 60 * 1e3;
var MAX_BODY_BYTES = 10 * 1024 * 1024;
var POST_ROUTES = Object.assign(/* @__PURE__ */ Object.create(null), {
  submit: "submit",
  cancel: "cancel",
  "open-in-loon": "open"
});
var SESSION_ENDED = "Session termin\xE9e \u2014 relance la commande.";
var BodyTooLarge = class extends Error {
};
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks2 = [];
    let size = 0;
    const onData = (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.off("data", onData);
        req.pause();
        reject(new BodyTooLarge());
        return;
      }
      chunks2.push(chunk);
    };
    req.on("data", onData);
    req.on("end", () => resolve(Buffer.concat(chunks2).toString("utf8")));
    req.on("error", reject);
    req.on("aborted", () => reject(new Error("aborted")));
    req.on("close", () => {
      if (!req.complete) reject(new Error("aborted"));
    });
  });
}
function parseSubmission(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const { subject, html } = parsed;
  if (typeof html !== "string") return null;
  if (subject !== null && subject !== void 0 && typeof subject !== "string") return null;
  return { subject: typeof subject === "string" ? subject : null, html };
}
function send(res, status, body, headers = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) return resolve();
    res.once("close", () => resolve());
    res.once("error", () => resolve());
    res.writeHead(status, {
      "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    });
    res.end(text, () => resolve());
  });
}
function pageCsp(nonce) {
  return `default-src 'none'; img-src * data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'`;
}
var startEditSession = async (options) => {
  const host = options.host ?? "127.0.0.1";
  const token = options.token ?? randomBytes2(24).toString("base64url");
  const prefix = `/s/${token}/`;
  const setTimer = options.setTimer ?? ((fn, ms) => {
    const handle2 = setTimeout(fn, ms);
    return () => clearTimeout(handle2);
  });
  let settle;
  const result = new Promise((resolve) => {
    settle = resolve;
  });
  let done = false;
  let busy = false;
  let endRequested = false;
  let origin = "";
  let cancelTimer = () => void 0;
  const server = createServer2((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) void send(res, 500, { error: "Internal error" });
    });
  });
  const finish = (outcome, respond) => {
    if (done) return;
    done = true;
    cancelTimer();
    void (respond ? respond() : Promise.resolve()).finally(() => {
      server.close();
      server.closeAllConnections();
      settle(outcome);
    });
  };
  const requestEnd = () => {
    if (busy) endRequested = true;
    else finish({ action: "timeout" });
  };
  async function handle(req, res) {
    const path = (req.url ?? "").split("?")[0];
    if (!path.startsWith(prefix)) return send(res, 404, "Not found");
    if (done) return req.method === "POST" ? send(res, 410, { error: SESSION_ENDED }) : send(res, 404, "Not found");
    const route = path.slice(prefix.length);
    if (req.method === "GET" && route === "") {
      const nonce = randomBytes2(16).toString("base64");
      const html = options.page(nonce);
      return new Promise((resolve) => {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": pageCsp(nonce),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          // `no-referrer` would make the page's POSTs send `Origin: null`
          "Referrer-Policy": "same-origin"
        });
        res.end(html, () => resolve());
      });
    }
    const action = req.method === "POST" ? POST_ROUTES[route] : void 0;
    if (!action || action === "open" && !options.onOpenInLoon) return send(res, 404, "Not found");
    if (req.headers.origin !== origin) return send(res, 403, { error: "Forbidden" });
    if (busy) return send(res, 409, { error: "Une action est d\xE9j\xE0 en cours." });
    if (action === "cancel") {
      finish({ action: "cancel" }, () => send(res, 200, { ok: true }));
      return;
    }
    busy = true;
    try {
      let raw;
      try {
        raw = await readBody(req);
      } catch (error) {
        if (error instanceof BodyTooLarge) {
          req.resume();
          await send(res, 413, { error: "Contenu trop volumineux." });
          return;
        }
        return await send(res, 400, { error: "Requ\xEAte interrompue." });
      }
      const submission = parseSubmission(raw);
      if (!submission) return await send(res, 400, { error: "Requ\xEAte invalide." });
      let answer;
      try {
        answer = await (action === "submit" ? options.onSubmit(submission) : options.onOpenInLoon(submission));
      } catch (error) {
        answer = { error: error instanceof Error ? error.message : String(error) };
      }
      if (done) return await send(res, 410, { error: SESSION_ENDED });
      if ("error" in answer) return await send(res, 422, { error: answer.error });
      if (action === "open") {
        if (!answer.redirect) return await send(res, 500, { error: "No Loon link" });
        finish({ action: "open", submission, value: answer.value, redirect: answer.redirect }, () => send(res, 200, { ok: true, redirect: answer.redirect }));
        return;
      }
      finish({ action: "submit", submission, value: answer.value }, () => send(res, 200, { ok: true }));
    } finally {
      busy = false;
      if (endRequested) finish({ action: "timeout" });
    }
  }
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port } = server.address();
  origin = `http://${host}:${port}`;
  cancelTimer = setTimer(requestEnd, options.timeoutMs ?? EDIT_TIMEOUT_MS);
  return {
    url: `${origin}${prefix}`,
    result,
    close: requestEnd
  };
};

// src/preview.ts
import { spawn } from "node:child_process";
import { chmodSync as chmodSync2, lstatSync, mkdirSync as mkdirSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";
var PAGE_STYLE = `
  body { margin: 0; background: #f3f3f1; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1c1c1a; }
  .loon-preview-envelope { max-width: 720px; margin: 24px auto 0; padding: 12px 16px; background: #fff; border-radius: 12px 12px 0 0; border-bottom: 1px solid #e6e6e2; font-size: 14px; }
  .loon-preview-envelope h1 { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: #8a8a84; text-transform: uppercase; letter-spacing: .04em; }
  .loon-preview-envelope table { border-collapse: collapse; width: 100%; }
  .loon-preview-envelope th { text-align: left; color: #8a8a84; font-weight: 500; padding: 2px 12px 2px 0; vertical-align: top; width: 1%; white-space: nowrap; }
  .loon-preview-loon { float: right; font-size: 13px; color: #2f5bd3; text-decoration: none; background: none; border: 0; padding: 0; cursor: pointer; font: inherit; }
  .loon-preview-loon:hover { text-decoration: underline; }
  .loon-preview-body { max-width: 720px; margin: 0 auto 24px; padding: 20px 16px; background: #fff; border-radius: 0 0 12px 12px; font-size: 15px; line-height: 1.5; box-sizing: border-box; }
  .loon-preview-body img { max-width: 100%; height: auto; }
`;
var EDIT_STYLE = `
  body.loon-preview-editing { display: flex; flex-direction: column; }
  body.loon-preview-editing .loon-preview-envelope, body.loon-preview-editing .loon-preview-body { width: 100%; box-sizing: border-box; }
  body.loon-preview-editing .loon-preview-actions { order: 1; width: 100%; }
  .loon-preview-subject { width: 100%; box-sizing: border-box; font: inherit; font-size: 15px; padding: 6px 8px; border: 1px solid #d6d6d0; border-radius: 6px; }
  .loon-preview-editable { min-height: 240px; outline: none; }
  .loon-preview-editable:focus { box-shadow: inset 0 0 0 2px #c9d6f7; }
  [data-loon-locked] { opacity: .6; cursor: not-allowed; }
  .loon-preview-actions { max-width: 720px; margin: 0 auto 32px; display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
  .loon-preview-actions button { font: inherit; font-size: 14px; padding: 8px 16px; border-radius: 8px; border: 1px solid #d6d6d0; background: #fff; cursor: pointer; }
  .loon-preview-actions button.primary { background: #1c1c1a; color: #fff; border-color: #1c1c1a; }
  .loon-preview-actions button:disabled { opacity: .5; cursor: default; }
  .loon-preview-status { flex: 1; font-size: 14px; color: #5c5c57; }
  .loon-preview-status.error { color: #b42318; }
  .loon-preview-done { max-width: 720px; margin: 64px auto; padding: 24px; background: #fff; border-radius: 12px; font-size: 16px; text-align: center; }
`;
function envelopeRows(content, subjectCell) {
  const rows = [];
  if (subjectCell !== void 0) rows.push(["Subject", subjectCell]);
  for (const [label, value] of [
    ["Subject", subjectCell === void 0 ? content.subject : void 0],
    ["From", content.from],
    ["To", content.to]
  ]) {
    if (value !== void 0 && value !== null && value !== "") rows.push([label, escapeHtml(String(value))]);
  }
  return rows;
}
function htmlDocument(title, csp, style, body, head = "", bodyClass = "") {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>${escapeHtml(title)}</title>
<style>${style}</style>
${head}</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
${body}
</body>
</html>
`;
}
function envelope(title, rows, loon) {
  const table = rows.length ? `<table>
${rows.map(([label, cell]) => `<tr><th>${label}</th><td>${cell}</td></tr>`).join("\n")}
</table>` : "";
  return `<div class="loon-preview-envelope">
${loon}<h1>${escapeHtml(title)}</h1>
${table}
</div>`;
}
var STATIC_PAGE_CSP = "default-src 'none'; img-src * data:; style-src 'unsafe-inline'";
function previewPage(title, content, loonHref) {
  const loon = loonHref ? `<a class="loon-preview-loon" href="${escapeHtml(loonHref)}" target="_blank" rel="noopener noreferrer">Ouvrir dans Loon</a>` : "";
  return htmlDocument(title, STATIC_PAGE_CSP, PAGE_STYLE, `${envelope(title, envelopeRows(content), loon)}
<div class="loon-preview-body">
${content.html}
</div>`);
}
function editablePage(title, content, options) {
  const hasSubject = typeof content.subject === "string";
  const subjectCell = hasSubject ? `<input class="loon-preview-subject" type="text" value="${escapeHtml(content.subject)}" aria-label="Subject">` : void 0;
  const loon = options.openInLoon ? `<button type="button" class="loon-preview-loon" data-loon-action="open-in-loon"${options.openInLoon === "discard" ? ' data-loon-discard="true"' : ""}>Ouvrir dans Loon</button>` : "";
  const nonce = escapeHtml(options.nonce);
  const csp = pageCsp(nonce);
  const script = `document.addEventListener('DOMContentLoaded', () => {
  const envelope = document.body.firstElementChild
  const actions = envelope.nextElementSibling
  const body = actions.nextElementSibling
  const subject = envelope.querySelector('input.loon-preview-subject')
  const status = actions.querySelector('.loon-preview-status')
  const buttons = Array.from(envelope.querySelectorAll('[data-loon-action]')).concat(Array.from(actions.querySelectorAll('[data-loon-action]')))
  try { document.execCommand('defaultParagraphSeparator', false, 'p') } catch (e) {}
  const bodyHtml = () => {
    const clone = body.cloneNode(true)
    for (const locked of clone.querySelectorAll('[data-loon-locked]')) {
      locked.removeAttribute('data-loon-locked')
      locked.removeAttribute('contenteditable')
    }
    return clone.innerHTML
  }
  const snapshot = () => JSON.stringify({ subject: subject ? subject.value : null, html: bodyHtml() })
  const initial = snapshot()
  let completed = false
  window.addEventListener('beforeunload', (event) => {
    if (completed || snapshot() === initial) return
    event.preventDefault()
    event.returnValue = ''
  })
  const show = (text, error) => { status.textContent = text; status.className = error ? 'error' : '' }
  const finish = (text) => {
    const box = document.createElement('div')
    box.className = 'loon-preview-done'
    box.textContent = text
    document.body.replaceChildren(box)
  }
  for (const button of buttons) {
    button.addEventListener('click', async () => {
      const action = button.dataset.loonAction
      if (button.dataset.loonDiscard === 'true' && snapshot() !== initial && !window.confirm('Les modifications faites ici seront perdues. Continuer ?')) return
      for (const b of buttons) b.disabled = true
      show('\u2026', false)
      try {
        const response = await fetch('./' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: snapshot() })
        let data = {}
        try { data = await response.json() } catch (e) {}
        if (!response.ok) {
          show(data.error || ('Erreur ' + response.status), true)
          for (const b of buttons) b.disabled = false
          return
        }
        completed = true
        if (data.redirect) { window.location.assign(data.redirect); return }
        finish(action === 'cancel' ? 'Annul\xE9 \u2014 rien n\u2019a \xE9t\xE9 enregistr\xE9 ni envoy\xE9. Vous pouvez fermer cet onglet.' : ${JSON.stringify(options.doneMessage).replace(/</g, "\\u003c")})
      } catch (e) {
        show('Le terminal ne r\xE9pond plus (commande arr\xEAt\xE9e ?).', true)
        for (const b of buttons) b.disabled = false
      }
    })
  }
})`;
  const html = options.lockSignature ? lockSignatureBlock(content.html) : content.html;
  const head = `<script nonce="${nonce}">
${script.replace(/<\//g, "<\\/")}
</script>
`;
  return htmlDocument(title, csp, PAGE_STYLE + EDIT_STYLE, `${envelope(title, envelopeRows(content, subjectCell), loon)}
<div class="loon-preview-actions">
<span class="loon-preview-status" role="status"></span>
<button type="button" data-loon-action="cancel">Annuler</button>
<button type="button" class="primary" data-loon-action="submit">${escapeHtml(options.submitLabel)}</button>
</div>
<div class="loon-preview-body loon-preview-editable" contenteditable="true">${html}</div>`, head, "loon-preview-editing");
}
function writePreview(title, content, target, io = {}, loonHref) {
  const dir = join2(io.tmpDir ?? tmpdir(), "loon-preview");
  (io.mkdir ?? privateDir)(dir);
  const stamp = (io.now?.() ?? /* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  const safe = (value) => value.replace(/[^A-Za-z0-9_-]/g, "_");
  const path = join2(dir, `${safe(target.kind)}-${safe(String(target.id))}-${stamp}.html`);
  (io.writeFile ?? ((file, text) => writeFileSync2(file, text, { encoding: "utf8", mode: 384 })))(path, previewPage(title, content, loonHref));
  return path;
}
function privateDir(dir) {
  mkdirSync2(dir, { recursive: true, mode: 448 });
  const stat = lstatSync(dir);
  const uid = process.getuid?.();
  if (!stat.isDirectory() || uid !== void 0 && stat.uid !== uid) {
    throw new Error(`${dir} is not a folder of yours: remove it, then retry.`);
  }
  if (uid !== void 0 && (stat.mode & 63) !== 0) chmodSync2(dir, 448);
}
function openerCommand(platform, path) {
  if (platform === "darwin") return { command: "open", args: [path] };
  if (platform === "win32") {
    if (/^https?:\/\//i.test(path)) return { command: "rundll32", args: ["url.dll,FileProtocolHandler", path] };
    return { command: "cmd", args: ["/c", "start", '""', path] };
  }
  return { command: "xdg-open", args: [path] };
}
function openFile(path, platform = process.platform) {
  const { command, args } = openerCommand(platform, path);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)));
  });
}

// src/resources.ts
var CRUD = ["list", "get", "create", "update", "delete"];
var NO_SHOW = ["list", "create", "update", "delete"];
var SEARCH = ["q", "status"];
var RESOURCES = [
  // Booking
  { name: "contacts", description: "Booking contacts", path: "/v1/groups/{group}/booking_contacts", listKey: "contacts", itemKey: "contact", actions: CRUD, filters: SEARCH },
  { name: "organizations", description: "Booking organizations", path: "/v1/groups/{group}/booking_organizations", listKey: "organizations", itemKey: "organization", actions: CRUD, filters: SEARCH },
  { name: "venues", description: "Booking venues", path: "/v1/groups/{group}/booking_venues", listKey: "venues", itemKey: "venue", actions: CRUD, filters: SEARCH },
  { name: "festivals", description: "Booking festivals", path: "/v1/groups/{group}/booking_festivals", listKey: "festivals", itemKey: "festival", actions: CRUD, filters: SEARCH },
  {
    name: "festival-editions",
    description: "Editions of a festival (needs --festival <id>)",
    path: "/v1/groups/{group}/booking_festivals/{festival}/editions",
    listKey: "editions",
    itemKey: "edition",
    actions: CRUD,
    filters: [],
    parent: { flag: "festival", placeholder: "{festival}" }
  },
  { name: "gigs", description: "Gigs (dates)", path: "/v1/groups/{group}/booking_gigs", listKey: "gigs", itemKey: "gig", actions: CRUD, filters: ["from", "to"] },
  {
    name: "requests",
    description: "Booking requests (also: transition)",
    path: "/v1/groups/{group}/booking_requests",
    listKey: "booking_requests",
    itemKey: "booking_request",
    actions: CRUD,
    filters: ["status", "booking_type", "festival_edition_id", "active", "archived"]
  },
  { name: "tours", description: "Tours", path: "/v1/groups/{group}/booking_tours", listKey: "tours", itemKey: "tour", actions: CRUD, filters: [] },
  {
    name: "messages",
    description: "Booking messages (mails, DMs)",
    path: "/v1/groups/{group}/booking_messages",
    listKey: "messages",
    itemKey: "message",
    actions: CRUD,
    filters: ["mailbox_id", "contact_id", "festival_id", "venue_id", "organization_id", "booking_request_id", "unlinked", "archived"]
  },
  { name: "collections", description: "Booking collections", path: "/v1/groups/{group}/booking_collections", listKey: "collections", itemKey: "collection", actions: NO_SHOW, filters: ["entity_type"] },
  {
    name: "templates",
    description: "Email templates (also: preview)",
    path: "/v1/groups/{group}/email_templates",
    listKey: "email_templates",
    itemKey: "email_template",
    actions: CRUD,
    filters: ["purpose", "target", "language"],
    filterParams: { target: "target_kind" }
  },
  { name: "signatures", description: "Email signatures (also: preview, default)", path: "/v1/groups/{group}/signatures", listKey: "signatures", itemKey: "signature", actions: CRUD, filters: [] },
  // Connecting a mailbox needs credentials / OAuth: done in the web app
  { name: "mailboxes", description: "Sender mailboxes and aliases", path: "/v1/groups/{group}/mailboxes", listKey: "mailboxes", itemKey: "mailbox", actions: ["list", "get", "update"], filters: [] },
  { name: "genres", description: "The closed vocabulary of booking genres", path: "/v1/booking_genres", listKey: "genres", itemKey: "genre", actions: ["list"], filters: [] },
  // Search memory (shared by the group)
  { name: "style-fits", description: "How records fit a style (also: put)", path: "/v1/groups/{group}/booking_style_fits", listKey: "style_fits", itemKey: "style_fit", actions: ["list"], filters: ["style", "fittable_type"] },
  { name: "research-attempts", description: "Sources read on records, and their outcome", path: "/v1/groups/{group}/booking_research_attempts", listKey: "research_attempts", itemKey: "research_attempt", actions: ["list", "create"], filters: ["researchable_type", "researchable_id", "source", "outcome"] },
  { name: "search-runs", description: "Log of searches (zone \xD7 style \xD7 type)", path: "/v1/groups/{group}/booking_search_runs", listKey: "search_runs", itemKey: "search_run", actions: ["list", "get", "create", "update"], filters: ["zone_name", "style", "entity_type", "since"] },
  // Release
  { name: "press-outlets", description: "Press outlets", path: "/v1/groups/{group}/press_outlets", listKey: "outlets", itemKey: "outlet", actions: CRUD, filters: [...SEARCH, "limit"] },
  { name: "press-contacts", description: "Press contacts", path: "/v1/groups/{group}/press_contacts", listKey: "contacts", itemKey: "contact", actions: CRUD, filters: [...SEARCH, "limit"] },
  { name: "press-collections", description: "Press contact collections", path: "/v1/groups/{group}/press_contact_collections", listKey: "collections", itemKey: "collection", actions: NO_SHOW, filters: [] },
  { name: "campaigns", description: "Release email campaigns (also: preview, send, test-send, schedule)", path: "/v1/groups/{group}/release_campaigns", listKey: "campaigns", itemKey: "campaign", actions: CRUD, filters: [] },
  {
    name: "campaign-recipients",
    description: "Recipients of a campaign (needs --campaign <id>)",
    path: "/v1/groups/{group}/release_campaigns/{campaign}/recipients",
    listKey: "recipients",
    itemKey: "recipient",
    actions: NO_SHOW,
    filters: [],
    parent: { flag: "campaign", placeholder: "{campaign}" }
  }
];
function findResource(name) {
  return RESOURCES.find((r) => r.name === name);
}
function needsGroup(resource) {
  return resource.path.includes("{group}");
}
function expandPath(template, values) {
  return template.replace(/\{(\w+)\}/g, (_match, key) => {
    const value = values[key];
    if (value === void 0 || value === "") throw new Error(`Missing value for {${key}}`);
    return encodeURIComponent(String(value));
  });
}
function unwrap(body, key) {
  if (body && typeof body === "object" && !Array.isArray(body) && key in body) {
    return body[key];
  }
  return body;
}

// src/search/normalize.ts
var PLACEHOLDERS = /* @__PURE__ */ new Set(["n/a", "na", "null", "none", "unknown", "inconnu", "-", "--", "?", "tbd", "aucun"]);
var ARTICLES = /* @__PURE__ */ new Set(["le", "la", "les", "l", "the", "het", "de", "el", "il", "lo", "los", "las"]);
function normText(value) {
  const text = String(value ?? "").normalize("NFKD").replace(new RegExp("\\p{M}", "gu"), "").toLowerCase();
  return text.replace(/[^a-z0-9]+/g, " ").trim();
}
function blank(value) {
  if (value === null || value === void 0) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return !trimmed || PLACEHOLDERS.has(normText(value)) || PLACEHOLDERS.has(trimmed.toLowerCase());
  }
  return false;
}
function nameKey(name) {
  const raw = String(name ?? "");
  let tokens = normText(raw.replace(/\([^)]*\)/g, " ")).split(" ").filter(Boolean);
  if (tokens.length === 0) tokens = normText(raw).split(" ").filter(Boolean);
  while (tokens.length > 1 && ARTICLES.has(tokens[0])) tokens = tokens.slice(1);
  return tokens.join(" ") || raw.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}
function cleanCity(city) {
  if (blank(city)) return null;
  const text = String(city).replace(/\s*\(.*$/, "").trim();
  return text.split(/\s*[,/]\s*/)[0].trim() || null;
}
var CITY_CANON = {
  brussels: "bruxelles",
  brussel: "bruxelles",
  antwerp: "antwerpen",
  anvers: "antwerpen",
  bruges: "brugge",
  gand: "gent",
  ghent: "gent",
  barcelone: "barcelona",
  rome: "roma",
  venise: "venezia",
  venice: "venezia",
  bologne: "bologna",
  saragosse: "zaragoza",
  lerida: "lleida",
  tarragone: "tarragona",
  luik: "liege",
  "the hague": "den haag",
  "la haye": "den haag",
  "s gravenhage": "den haag",
  munich: "munchen",
  nuremberg: "nurnberg",
  cologne: "koln",
  francfort: "frankfurt",
  "frankfurt am main": "frankfurt",
  "francfort sur le main": "frankfurt",
  hanover: "hannover",
  hanovre: "hannover",
  hambourg: "hamburg",
  breme: "bremen",
  vienna: "wien",
  vienne: "wien",
  geneve: "geneva",
  genf: "geneva",
  bale: "basel",
  berne: "bern",
  lucerne: "luzern",
  ypres: "ieper",
  courtrai: "kortrijk",
  malines: "mechelen",
  louvain: "leuven",
  prague: "praha",
  milan: "milano",
  turin: "torino",
  florence: "firenze",
  naples: "napoli",
  seville: "sevilla",
  saragossa: "zaragoza",
  "freiburg im breisgau": "freiburg",
  "fribourg en brisgau": "freiburg"
};
function cityKey(city) {
  const key = normText(cleanCity(city));
  return CITY_CANON[key] ?? key;
}
var RE_EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
function normEmail(value) {
  if (blank(value)) return null;
  let text = String(value);
  try {
    text = decodeURIComponent(text);
  } catch {
  }
  const email = text.trim().toLowerCase().replace(/^mailto:/, "").split("?")[0].trim().replace(/^[ .,;<>]+|[ .,;<>]+$/g, "");
  return RE_EMAIL.test(email) ? email : null;
}
var COUNTRY_NAMES = {
  FR: "France",
  DE: "Germany",
  BE: "Belgium",
  NL: "Netherlands",
  CH: "Switzerland",
  AT: "Austria",
  ES: "Spain",
  PT: "Portugal",
  IT: "Italy",
  UK: "United Kingdom",
  GB: "United Kingdom",
  IE: "Ireland",
  LU: "Luxembourg",
  DK: "Denmark",
  SE: "Sweden",
  NO: "Norway",
  FI: "Finland",
  PL: "Poland",
  CZ: "Czech Republic",
  HU: "Hungary",
  RO: "Romania",
  HR: "Croatia",
  SI: "Slovenia",
  SK: "Slovakia",
  BG: "Bulgaria",
  GR: "Greece",
  US: "United States",
  CA: "Canada",
  LI: "Liechtenstein"
};
var COUNTRY_ALIASES = {
  france: "FR",
  belgium: "BE",
  belgique: "BE",
  belgie: "BE",
  netherlands: "NL",
  "the netherlands": "NL",
  "pays bas": "NL",
  nederland: "NL",
  holland: "NL",
  spain: "ES",
  espagne: "ES",
  espana: "ES",
  italy: "IT",
  italie: "IT",
  italia: "IT",
  germany: "DE",
  allemagne: "DE",
  deutschland: "DE",
  switzerland: "CH",
  suisse: "CH",
  luxembourg: "LU",
  "united kingdom": "UK",
  "royaume uni": "UK",
  uk: "UK",
  gb: "UK",
  england: "UK",
  portugal: "PT",
  austria: "AT",
  autriche: "AT",
  ireland: "IE",
  irlande: "IE",
  czechia: "CZ",
  "czech republic": "CZ",
  poland: "PL",
  pologne: "PL"
};
for (const [code, name] of Object.entries(COUNTRY_NAMES)) COUNTRY_ALIASES[normText(name)] ??= code === "GB" ? "UK" : code;
function normCountry(value) {
  if (blank(value)) return null;
  const key = normText(value);
  if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
  if (key.length === 2) {
    const code = key.toUpperCase();
    return code === "GB" ? "UK" : code;
  }
  return null;
}
function countryForLoon(value) {
  const code = normCountry(value);
  if (!code) return blank(value) ? null : String(value).trim();
  return COUNTRY_NAMES[code] ?? code;
}
var LANGUAGES = {
  francais: "fr",
  french: "fr",
  anglais: "en",
  english: "en",
  neerlandais: "nl",
  dutch: "nl",
  nederlands: "nl",
  espagnol: "es",
  spanish: "es",
  italien: "it",
  italian: "it",
  allemand: "de",
  german: "de",
  ca: "es",
  catalan: "es"
};
function normLanguage(value) {
  if (blank(value)) return null;
  const key = normText(value);
  if (LANGUAGES[key]) return LANGUAGES[key];
  return key.length === 2 ? key : null;
}
var COUNTRY_LANGUAGE = { FR: "fr", NL: "nl", ES: "es", IT: "it", DE: "de", AT: "de", UK: "en", IE: "en", LU: "fr" };
function languageFor(country, zip) {
  const code = normCountry(country);
  if (!code) return null;
  if (code === "BE") {
    const digits = String(zip ?? "").replace(/\D/g, "");
    if (digits.length !== 4) return null;
    const n = Number(digits);
    if (n >= 1300 && n < 1500 || n >= 4e3 && n < 8e3) return "fr";
    if (n >= 1500 && n < 4e3 || n >= 8e3) return "nl";
    return null;
  }
  return COUNTRY_LANGUAGE[code] ?? null;
}
var CALLING_CODES = {
  FR: "33",
  BE: "32",
  NL: "31",
  ES: "34",
  IT: "39",
  DE: "49",
  CH: "41",
  LU: "352",
  UK: "44",
  PT: "351",
  AT: "43",
  IE: "353",
  CZ: "420",
  PL: "48"
};
function normPhone(value, country) {
  if (blank(value)) return null;
  const raw = String(value).split(/[/;]| ou | or /)[0].trim().replace("(0)", "");
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) return digits.length >= 9 ? digits : null;
  if (digits.length < 8) return null;
  const code = CALLING_CODES[normCountry(country) ?? ""];
  if (code && digits.startsWith("0")) return `+${code}${digits.slice(1)}`;
  return null;
}
function urlHost(url) {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url.replace(/^\/+/, "")}`).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}
var FORBIDDEN_HOSTS = ["setlist.fm"];
function forbiddenUrl(url) {
  const host = urlHost(url) ?? "";
  return FORBIDDEN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
function normWebsite(value) {
  if (blank(value)) return null;
  let url = String(value).trim().split(/\s+/)[0].replace(/[,;]+$/, "");
  if (!/^https?:\/\//i.test(url)) url = `https://${url.replace(/^\/+/, "")}`;
  const host = urlHost(url);
  if (!host || !host.includes(".") || forbiddenUrl(url)) return null;
  return url;
}
function normInstagram(value) {
  if (blank(value)) return null;
  const text = String(value).trim();
  const match = /instagram\.com\/([^/?#\s]+)/i.exec(text);
  const handle = (match ? match[1] : text.split(/\s+/)[0]).replace(/^@+/, "").replace(/^[/ ]+|[/ ]+$/g, "").toLowerCase();
  if (["p", "reel", "reels", "explore", "stories", "accounts"].includes(handle)) return null;
  return /^[a-z0-9._]{2,30}$/.test(handle) ? handle : null;
}
function normFacebook(value) {
  if (blank(value)) return null;
  const text = String(value).trim();
  if (!/facebook\.com|fb\.com/i.test(text)) {
    return /^[\w.-]+$/.test(text) ? `https://facebook.com/${text}` : null;
  }
  let parts;
  try {
    parts = new URL(text.includes("//") ? text : `https://${text}`);
  } catch {
    return null;
  }
  const path = parts.pathname.replace(/\/+$/, "");
  if (parts.search && path.includes("profile.php")) return `https://facebook.com${path}${parts.search}`;
  const bare = path.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (["home.php", "index.php", "login.php", "sharer.php", "login", "sharer"].includes(bare)) return null;
  return path ? `https://facebook.com${path}` : null;
}
var FB_NOT_PAGES = /* @__PURE__ */ new Set([
  "media",
  "watch",
  "profile.php",
  "photo",
  "photo.php",
  "photos",
  "video.php",
  "videos",
  "permalink.php",
  "story.php",
  "share",
  "sharer",
  "sharer.php",
  "hashtag",
  "search",
  "login",
  "login.php",
  "home.php",
  "index.php",
  "reel",
  "reels",
  "stories",
  "marketplace",
  "gaming",
  "help"
]);
var FB_SECTIONS = /* @__PURE__ */ new Set(["groups", "events"]);
function facebookKey(url) {
  if (!url) return null;
  const query = /[?&]id=(\d+)/.exec(url);
  if (query) return query[1];
  let path;
  try {
    path = new URL(url.includes("//") ? url : `https://${url}`).pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  } catch {
    return null;
  }
  path = path.replace(/^(pg|pages)\//, "").replace(/\/about$/, "");
  const tail = /(\d{8,})$/.exec(path);
  if (tail) return tail[1];
  const [first, ...rest] = path.split("/");
  if (FB_NOT_PAGES.has(first)) return null;
  if (FB_SECTIONS.has(first)) {
    const slug = rest[0];
    return slug ? `${first}/${slug}` : null;
  }
  return first || null;
}
var SHARED_HOSTS = [
  "linktr.ee",
  "linkin.bio",
  "beacons.ai",
  "bio.link",
  "lnk.bio",
  "linkfly.to",
  "carrd.co",
  "helloasso.com",
  "bandcamp.com",
  "soundcloud.com",
  "youtube.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "sites.google.com",
  "wixsite.com",
  "wordpress.com",
  "blogspot.com",
  "weebly.com",
  "ticket.monster",
  "eventbrite.com",
  "eventbrite.fr",
  "songkick.com",
  "bandsintown.com",
  "shotgun.live",
  "dice.fm",
  "wikipedia.org"
];
function isSharedHost(host) {
  return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
function siteParts(url) {
  if (!url) return [null, ""];
  let parts;
  try {
    parts = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return [null, ""];
  }
  const host = parts.hostname.toLowerCase().replace(/^www\./, "") || null;
  let path = parts.pathname.toLowerCase().replace(/\/+$/, "");
  path = path.replace(/\/(index\.(html?|php)|home|accueil)$/, "");
  path = path.replace(/^\/(fr|nl|en|es|it|de|ca)$/, "");
  return [host, path];
}
var SECOND_LEVEL = /* @__PURE__ */ new Set(["co", "com", "org", "net", "ac", "gov", "edu"]);
function siteRoot(website) {
  const [host] = siteParts(website);
  if (!host || isSharedHost(host)) return null;
  const labels = host.split(".");
  const keep = labels.length >= 3 && SECOND_LEVEL.has(labels[labels.length - 2]) ? 3 : 2;
  return labels.slice(-keep).join(".");
}
function emailOnSite(email, website) {
  const root = siteRoot(website);
  if (!root) return null;
  const domain = email.split("@").pop() ?? "";
  return domain === root || domain.endsWith(`.${root}`);
}
var FREE_MAIL = /* @__PURE__ */ new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.fr",
  "outlook.com",
  "outlook.fr",
  "live.com",
  "live.fr",
  "live.nl",
  "yahoo.com",
  "yahoo.fr",
  "icloud.com",
  "me.com",
  "protonmail.com",
  "proton.me",
  "gmx.com",
  "gmx.fr",
  "gmx.de",
  "orange.fr",
  "free.fr",
  "laposte.net",
  "sfr.fr",
  "wanadoo.fr",
  "telenet.be",
  "skynet.be",
  "ziggo.nl",
  "xs4all.nl",
  "kpnmail.nl",
  "planet.nl"
]);
var BOOKING_WORDS = /* @__PURE__ */ new Set([
  "book",
  "booker",
  "bookers",
  "booking",
  "bookings",
  "boeking",
  "boekingen",
  "concert",
  "concerts",
  "concerten",
  "gig",
  "gigs",
  "band",
  "bands",
  "tour",
  "tours",
  "tournee",
  "tournees",
  "contratacion"
]);
var PROG_WORDS = /* @__PURE__ */ new Set([
  "prog",
  "progra",
  "programmation",
  "programmatie",
  "programma",
  "programmering",
  "programmer",
  "programmeur",
  "programmatrice",
  "programacion",
  "programacio",
  "muziek",
  "muzikanten",
  "music",
  "musique",
  "musica",
  "artist",
  "artists",
  "artiste",
  "artistes",
  "live"
]);
var BOOKING_SUFFIXES = ["booking", "bookings", "booker"];
var PROG_SUFFIXES = ["programmer", "programmeur", "programmation", "programmatie"];
function emailRank(email, kind) {
  if (kind) return kind === "booking" ? 3 : kind === "programmation" ? 2 : 1;
  const words = (email.split("@")[0] ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => BOOKING_WORDS.has(w) || BOOKING_SUFFIXES.some((s) => w.endsWith(s)))) return 3;
  if (words.some((w) => PROG_WORDS.has(w) || PROG_SUFFIXES.some((s) => w.endsWith(s)))) return 2;
  return 1;
}
function emailKind(email) {
  const rank = emailRank(email);
  return rank === 3 ? "booking" : rank === 2 ? "programmation" : "generique";
}
function withZip(address, zip) {
  const street = String(address ?? "").trim();
  const code = String(zip ?? "").trim();
  if (!code || !street) return street;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "i").test(street) ? street : `${street}, ${code}`;
}
function normInt(value) {
  if (blank(value)) return null;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : null;
  const text = String(value);
  const match = /\d{1,3}(?:[ ., ]\d{3})+(?!\d)/.exec(text) ?? /\d+/.exec(text);
  return match ? Number(match[0].replace(/\D/g, "")) : null;
}
function styleKey(style) {
  return normText(style).replace(/ /g, "-");
}
function genreKey(text) {
  return text.normalize("NFD").replace(new RegExp("\\p{Mn}", "gu"), "").toLowerCase().replace(/[\p{Pd}­]/gu, " ").replace(/[’‘ʼ]/g, "'").replace(/\s+/g, " ").trim();
}
function asList(value) {
  if (blank(value)) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[;,|]/);
  return list.map((v) => String(v).trim()).filter(Boolean);
}
function resolveGenre(term, vocabulary) {
  const key = genreKey(term);
  const direct = vocabulary.find((g) => genreKey(g) === key);
  if (direct) return [direct];
  return (vocabulary.aliases?.[key] ?? []).filter((g) => vocabulary.includes(g));
}
function filterGenres(value, vocabulary) {
  const kept = [];
  const dropped = [];
  for (const entry of asList(value)) {
    const genres = resolveGenre(entry, vocabulary);
    if (genres.length) {
      for (const genre of genres) if (!kept.includes(genre)) kept.push(genre);
    } else if (!dropped.includes(entry)) {
      dropped.push(entry);
    }
  }
  return { kept, dropped };
}
function canonicalGenre(style, vocabulary) {
  const genres = resolveGenre(style, vocabulary);
  return genres.length === 1 ? genres[0] : null;
}
function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = (d) => d * Math.PI / 180;
  const h = Math.sin((rad(lat2) - rad(lat1)) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin((rad(lon2) - rad(lon1)) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// src/search/match.ts
var NEAR_KM = 30;
var NEAR_NAME = 0.85;
var SURE_NAME = 0.6;
function sequenceRatio(a, b) {
  const total = a.length + b.length;
  if (total === 0) return 1;
  const matches = (aLo, aHi, bLo, bHi) => {
    let bestI = aLo;
    let bestJ = bLo;
    let bestSize = 0;
    let prev = /* @__PURE__ */ new Map();
    for (let i = aLo; i < aHi; i++) {
      const next = /* @__PURE__ */ new Map();
      for (let j = bLo; j < bHi; j++) {
        if (a[i] !== b[j]) continue;
        const k = (prev.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestSize) {
          bestI = i - k + 1;
          bestJ = j - k + 1;
          bestSize = k;
        }
      }
      prev = next;
    }
    if (bestSize === 0) return 0;
    return bestSize + matches(aLo, bestI, bLo, bestJ) + matches(bestI + bestSize, aHi, bestJ + bestSize, bHi);
  };
  return 2 * matches(0, a.length, 0, b.length) / total;
}
function similar(a, b) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length >= 4 && y.length >= 4 && (` ${y} `.includes(` ${x} `) || ` ${x} `.includes(` ${y} `))) return 0.9;
  return sequenceRatio(x, y);
}
var MatchIndex = class {
  type;
  byId = /* @__PURE__ */ new Map();
  keys = /* @__PURE__ */ new Map();
  byCity = /* @__PURE__ */ new Map();
  constructor(type, records) {
    this.type = type;
    for (const record of records) this.add(record);
  }
  /** Adds a record (e.g. one just created, so a later duplicate in the same plan finds it). */
  /** Adds a record, or re-indexes one whose fields were filled (each key once). */
  add(record) {
    this.byId.set(record.id, record);
    const city = cityKey(record.city);
    const inCity = this.byCity.get(city) ?? [];
    if (!inCity.includes(record)) this.byCity.set(city, [...inCity, record]);
    for (const [kind, value] of this.keysOf(record)) {
      const id = `${kind}\0${value}`;
      const list = this.keys.get(id) ?? [];
      if (!list.includes(record)) this.keys.set(id, [...list, record]);
    }
  }
  hits(kind, value) {
    return this.keys.get(`${kind}\0${value}`) ?? [];
  }
  keysOf(record) {
    const out = [["nom", nameKey(record.name)]];
    if (this.type === "contact") {
      const email = normEmail(record.email);
      if (email) out.push(["email", email]);
      return out.filter(([, v]) => v);
    }
    const [host, path] = siteParts(normWebsite(record.website));
    if (host && (path || !isSharedHost(host))) out.push(["site", host + path]);
    if (host && !isSharedHost(host)) out.push(["domaine", host]);
    const instagram = normInstagram(record.instagram_handle);
    if (instagram) out.push(["instagram", instagram]);
    const facebook = facebookKey(normFacebook(record.facebook_url));
    if (facebook) out.push(["facebook", facebook]);
    const seen = /* @__PURE__ */ new Set();
    return out.filter(([kind, value]) => {
      const id = `${kind}\0${value}`;
      if (!value || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  /** Site > Instagram > Facebook > name + city. */
  match(row) {
    let doubts = null;
    for (const [kind, value] of this.keysOf(row)) {
      if (kind === "nom") continue;
      const hits = this.hits(kind, value);
      const near = hits.filter((r) => similar(r.name, row.name) >= SURE_NAME);
      const sure = near.filter((r) => this.type === "contact" || sameCity(r, row) !== false);
      if (sure.length === 1) return { decision: "match", record: sure[0], method: kind };
      if (sure.length > 1) {
        const exact = sure.filter((r) => normText(r.name) === normText(row.name));
        if (exact.length === 1) return { decision: "match", record: exact[0], method: `${kind}+nom` };
        return { decision: "arbitrate", reason: `${sure.length} fiches Loon avec le m\xEAme ${kind}`, candidates: sure };
      }
      if (hits.length && kind !== "domaine" && !doubts) {
        doubts = { reason: `m\xEAme ${kind}, ${near.length ? "autre ville" : "nom diff\xE9rent"}`, candidates: hits };
      }
    }
    return this.matchName(row, doubts);
  }
  matchName(row, doubts) {
    const key = nameKey(row.name);
    const hits = this.hits("nom", key);
    const same = hits.filter((r) => sameCity(r, row) === true);
    if (same.length === 1) return { decision: "match", record: same[0], method: "nom+ville" };
    if (same.length > 1) return { decision: "arbitrate", reason: "plusieurs fiches Loon au m\xEAme nom dans la ville", candidates: same };
    if (doubts) return { decision: "arbitrate", ...doubts };
    const unknown = hits.filter((r) => sameCity(r, row) === null && sameCountry(r, row) !== false);
    if (this.type === "organization" || this.type === "festival") {
      const full = normText(row.name);
      if (unknown.length === 1 && hits.length === 1 && full.length >= 6 && normText(hits[0].name) === full) {
        return { decision: "match", record: unknown[0], method: "nom" };
      }
      if (hits.length) return { decision: "arbitrate", reason: "m\xEAme nom, ville diff\xE9rente ou inconnue", candidates: hits };
    }
    if (unknown.length) return { decision: "arbitrate", reason: "m\xEAme nom, ville inconnue", candidates: unknown };
    if (this.type === "contact" && hits.length && key.includes(" ")) {
      return { decision: "arbitrate", reason: "m\xEAme nom, autre ville", candidates: hits };
    }
    if (this.type !== "contact") {
      const close = hits.filter((r) => sameCountry(r, row) !== false && (distance(r, row) ?? 0) <= NEAR_KM);
      if (close.length) return { decision: "arbitrate", reason: "m\xEAme nom, autre ville, distance faible ou inconnue", candidates: close };
      const city = cityKey(row.city);
      const alike = city ? (this.byCity.get(city) ?? []).filter((r) => similar(r.name, row.name) >= NEAR_NAME) : [];
      if (alike.length) return { decision: "arbitrate", reason: "nom proche dans la m\xEAme ville", candidates: alike };
    }
    return { decision: "new" };
  }
};
function sameCity(a, b) {
  const x = cityKey(a.city);
  const y = cityKey(b.city);
  return x && y ? x === y : null;
}
function sameCountry(a, b) {
  const x = normCountry(a.country);
  const y = normCountry(b.country);
  return x && y ? x === y : null;
}
function distance(a, b) {
  const points = [a.latitude, a.longitude, b.latitude, b.longitude];
  if (points.some((p) => p === null || p === void 0 || blank(p))) return null;
  return distanceKm(Number(a.latitude), Number(a.longitude), Number(b.latitude), Number(b.longitude));
}
function brief(record) {
  return { loon_id: record.id, name: record.name, city: record.city ?? null };
}

// src/search/memory.ts
var FITS = ["core", "occasional", "marginal", "out", "closed", "unknown"];
var FITTABLE_TYPES = ["venue", "festival", "organization"];
var OUTCOMES = ["found", "not_found", "blocked"];
var ENRICH_SOURCES = ["site_officiel", "instagram", "facebook", "linktree", "registre", "annuaire", "presse", "websearch"];
var ALL_SOURCES = [...ENRICH_SOURCES, "osm", "musicbrainz", "vnpf"];
var UNREACHABLE_AFTER = 3;
var ID_CHUNK = 150;
var ATTEMPT_ID_CHUNK = 25;
var PAGE_LIMIT = 1e3;
var FAILURE_WINDOW_DAYS = 365;
function chunks(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
async function fetchFits(client, groupId, type, ids, style) {
  const out = /* @__PURE__ */ new Map();
  if (!FITTABLE_TYPES.includes(type)) return out;
  for (const part of chunks([...new Set(ids)], ID_CHUNK)) {
    const body = await client.get(`/v1/groups/${groupId}/booking_style_fits`, { style, fittable_type: type, fittable_ids: part, limit: PAGE_LIMIT });
    for (const fit of body?.style_fits ?? []) out.set(fit.fittable_id, fit);
  }
  return out;
}
async function fetchAttempts(client, groupId, type, ids) {
  const out = /* @__PURE__ */ new Map();
  for (const part of chunks([...new Set(ids)], ATTEMPT_ID_CHUNK)) {
    const body = await client.get(`/v1/groups/${groupId}/booking_research_attempts`, {
      researchable_type: type,
      researchable_ids: part,
      limit: PAGE_LIMIT
    });
    for (const attempt of body?.research_attempts ?? []) {
      out.set(attempt.researchable_id, [...out.get(attempt.researchable_id) ?? [], attempt]);
    }
  }
  return out;
}
function recentFailure(a, now) {
  if (a.outcome !== "not_found") return false;
  if (!a.created_at) return true;
  const at = Date.parse(a.created_at);
  return Number.isNaN(at) || now.getTime() - at <= FAILURE_WINDOW_DAYS * 864e5;
}
function failedSources(attempts, now = /* @__PURE__ */ new Date()) {
  return [...new Set(attempts.filter((a) => recentFailure(a, now)).map((a) => a.source))];
}
function applicableSources(record) {
  const needs = {
    site_officiel: record.website,
    instagram: record.instagram_handle,
    linktree: record.instagram_handle,
    facebook: record.facebook_url
  };
  const bare = blank(record.website) && blank(record.instagram_handle) && blank(record.facebook_url);
  const catalog = bare ? ["websearch", ...ENRICH_SOURCES.slice(0, -1)] : [...ENRICH_SOURCES];
  return catalog.filter((s) => !(s in needs) || !blank(needs[s]));
}
function nextSource(record, attempts, now = /* @__PURE__ */ new Date()) {
  const done = new Set(attempts.filter((a) => a.outcome === "found" || recentFailure(a, now)).map((a) => a.source));
  const blocked = new Set(attempts.filter((a) => a.outcome === "blocked").map((a) => a.source));
  const candidates = applicableSources(record).filter((s) => !done.has(s));
  const fresh = candidates.filter((s) => !blocked.has(s));
  return fresh[0] ?? candidates[0] ?? null;
}
function summarizeAttempts(record, attempts, now = /* @__PURE__ */ new Date()) {
  const failed = failedSources(attempts, now).length;
  return {
    tried: attempts.map((a) => ({ source: a.source, outcome: a.outcome })),
    failed_sources: failed,
    unreachable: failed >= UNREACHABLE_AFTER,
    next_source: nextSource(record, attempts, now)
  };
}
var hasChannel = (r, phoneToo = true) => Boolean(r) && r.status !== "inactive" && (!blank(r.email) || phoneToo && !blank(r.phone));
function missingFields(type, record, lookups = {}) {
  const missing = [];
  const form = typeof record.notes === "string" && /formulaire de contact/i.test(record.notes);
  const own = !blank(record.email) || !blank(record.phone) || form;
  const contactIds = (ids) => ids.filter((id) => typeof id === "number");
  let reachable = own;
  if (type === "venue") {
    if (blank(record.address)) missing.push("address");
    const contacts = contactIds([record.contact_id, ...record.secondary_contact_ids ?? []]);
    reachable ||= contacts.some((id) => hasChannel(lookups.contacts?.get(id), false));
    reachable ||= hasChannel(lookups.organizations?.get(record.booking_organization_id), false);
  } else if (type === "organization") {
    const contacts = contactIds([record.primary_contact_id, ...record.contact_ids ?? []]);
    reachable ||= contacts.some((id) => hasChannel(lookups.contacts?.get(id), false));
  } else if (type === "festival") {
    reachable ||= hasChannel(lookups.organizations?.get(record.organization_id));
    reachable ||= hasChannel(lookups.contacts?.get(record.contact_id));
  } else {
    reachable = !blank(record.email) || !blank(record.phone);
  }
  if (!reachable) missing.push("contact");
  return missing;
}

// src/search/types.ts
var ENTITY_TYPES = ["organization", "venue", "festival", "contact"];
var DEFAULT_RADIUS_KM = 12;

// src/search/apply.ts
var COMMON_FIELDS = ["name", "email", "phone", "website", "instagram_handle", "facebook_url", "address", "city", "country", "language", "latitude", "longitude", "notes"];
var FIELDS = {
  venue: [...COMMON_FIELDS, "capacity", "genres"],
  festival: [...COMMON_FIELDS, "genres"],
  organization: [...COMMON_FIELDS, "organization_type"],
  contact: [...COMMON_FIELDS, "first_name", "last_name", "role", "role_description", "tags", "sources"]
};
var INPUT_ONLY = /* @__PURE__ */ new Set(["zip_code", "contact_form_url", "contact_type", "email_kind", "source_url"]);
var NEVER_UPDATED = /* @__PURE__ */ new Set(["name", "status", "latitude", "longitude"]);
var COMPARED = ["email", "phone", "website", "instagram_handle", "facebook_url"];
var ORGANIZATION_TYPES = ["association", "label", "agency", "promoter", "management", "collective", "other"];
var CONTACT_ROLES = { booker: "Booker", programmer: "Programmation", manager: "Manager", promoter: "Organisation" };
var HUMAN_FITS = /* @__PURE__ */ new Set(["core", "occasional"]);
var NOT_CREATED_FITS = /* @__PURE__ */ new Set(["out", "closed"]);
function buildPayload(type, fields, vocabulary) {
  const country = normCountry(fields.country);
  const payload = {};
  const unknownFields = Object.keys(fields).filter((k) => !FIELDS[type].includes(k) && !INPUT_ONLY.has(k));
  let droppedGenres = [];
  let droppedPhone = null;
  let website = blank(fields.website) ? null : String(fields.website).trim();
  let instagram = fields.instagram_handle;
  let facebook = fields.facebook_url;
  if (website && /instagram\.com/i.test(website)) {
    instagram = blank(instagram) ? website : instagram;
    website = null;
  } else if (website && /facebook\.com|fb\.com/i.test(website)) {
    facebook = blank(facebook) ? website : facebook;
    website = null;
  }
  for (const field of FIELDS[type]) {
    const value = fields[field];
    let clean;
    switch (field) {
      case "email":
        clean = normEmail(value);
        break;
      case "phone":
        clean = normPhone(value, country);
        if (clean === null && !blank(value)) droppedPhone = String(value).trim();
        break;
      case "website":
        clean = normWebsite(website);
        break;
      case "instagram_handle":
        clean = normInstagram(instagram);
        break;
      case "facebook_url":
        clean = normFacebook(facebook);
        break;
      case "country":
        clean = countryForLoon(value);
        break;
      case "language":
        clean = normLanguage(value) ?? languageFor(country, fields.zip_code);
        break;
      case "address":
        clean = blank(value) ? null : withZip(value, fields.zip_code) || null;
        break;
      case "capacity": {
        const n = normInt(value);
        clean = n && n > 0 ? n : null;
        break;
      }
      case "latitude":
      case "longitude": {
        const n = blank(value) ? NaN : Number(value);
        clean = Number.isFinite(n) ? n : null;
        break;
      }
      case "genres": {
        const { kept, dropped } = filterGenres(value, vocabulary);
        clean = kept;
        droppedGenres = dropped;
        break;
      }
      case "tags":
      case "sources":
        clean = asList(value);
        break;
      case "organization_type": {
        const t = normText(value);
        clean = blank(value) ? null : ORGANIZATION_TYPES.includes(t) ? t : "other";
        break;
      }
      default:
        clean = blank(value) ? null : String(value).replace(/[ \t]+/g, " ").trim();
    }
    if (!blank(clean)) payload[field] = clean;
  }
  if (payload.latitude === void 0 || payload.longitude === void 0) {
    delete payload.latitude;
    delete payload.longitude;
  }
  const form = normWebsite(fields.contact_form_url);
  if (form && !String(payload.notes ?? "").includes(form)) {
    payload.notes = [payload.notes, `Formulaire de contact : ${form}`].filter(Boolean).join("\n");
  }
  if (type === "contact") {
    if (!payload.name) {
      const full = [payload.first_name, payload.last_name].filter(Boolean).join(" ");
      if (full) payload.name = full;
    }
    const role = CONTACT_ROLES[normText(fields.contact_type)];
    if (!payload.role && role) payload.role = role;
  }
  return { payload, droppedGenres, droppedPhone, unknownFields };
}
function sameValue(field, a, b) {
  const x = String(a);
  const y = String(b);
  switch (field) {
    case "phone":
      return x.replace(/\D/g, "").slice(-8) === y.replace(/\D/g, "").slice(-8);
    case "website": {
      const [h1, p1] = siteParts(normWebsite(x));
      const [h2, p2] = siteParts(normWebsite(y));
      return h1 === h2 && p1 === p2;
    }
    case "instagram_handle":
      return normInstagram(x) === normInstagram(y);
    case "facebook_url":
      return facebookKey(normFacebook(x)) === facebookKey(normFacebook(y));
    default:
      return x.trim().toLowerCase() === y.trim().toLowerCase();
  }
}
function complement(record, payload) {
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    if (NEVER_UPDATED.has(key)) continue;
    if (blank(record[key])) out[key] = value;
  }
  return out;
}
function divergences(record, payload) {
  const out = {};
  for (const field of COMPARED) {
    if (!blank(record[field]) && !blank(payload[field]) && !sameValue(field, record[field], payload[field])) {
      out[field] = { loon: record[field], found: payload[field] };
    }
  }
  return out;
}
var isReadOnly = (record) => record.shared === true || record.source === "public";
var RESOURCE_PATHS = {
  venue: { path: "booking_venues", listKey: "venues", itemKey: "venue" },
  festival: { path: "booking_festivals", listKey: "festivals", itemKey: "festival" },
  organization: { path: "booking_organizations", listKey: "organizations", itemKey: "organization" },
  contact: { path: "booking_contacts", listKey: "contacts", itemKey: "contact" }
};
async function listRecords(client, groupId, type) {
  const { path, listKey } = RESOURCE_PATHS[type];
  const body = await client.get(`/v1/groups/${groupId}/${path}`);
  return body?.[listKey] ?? [];
}
async function fetchVocabulary(client) {
  const body = await client.get("/v1/booking_genres");
  const vocabulary = [...body?.genres ?? []];
  if (body?.aliases && typeof body.aliases === "object") vocabulary.aliases = body.aliases;
  return vocabulary;
}
var PlanError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "PlanError";
  }
};
var ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value) {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = /* @__PURE__ */ new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function parsePlan(raw) {
  const plan = Array.isArray(raw) ? { records: raw } : raw;
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.records)) throw new PlanError('The plan must be { "records": [...] } (or an array of records)');
  const problems = [];
  const refs = /* @__PURE__ */ new Set();
  plan.records.forEach((record, i) => {
    const at = `records[${i}]`;
    if (!record || typeof record !== "object") {
      problems.push(`${at}: not an object`);
      return;
    }
    if (!ENTITY_TYPES.includes(record.type)) problems.push(`${at}: type must be one of ${ENTITY_TYPES.join(", ")}`);
    if (record.fields !== void 0 && (typeof record.fields !== "object" || record.fields === null || Array.isArray(record.fields))) problems.push(`${at}: fields must be an object`);
    if (record.loon_id !== void 0 && !Number.isInteger(record.loon_id)) problems.push(`${at}: loon_id must be an integer`);
    if (record.loon_id === void 0 && blank(record.fields?.name) && !(record.type === "contact" && (record.fields?.first_name || record.fields?.last_name))) {
      problems.push(`${at}: fields.name is required (or a loon_id)`);
    }
    if (record.ref !== void 0) {
      if (typeof record.ref !== "string" || !record.ref) problems.push(`${at}: ref must be a non-empty string`);
      else if (refs.has(record.ref)) problems.push(`${at}: duplicate ref "${record.ref}"`);
      else refs.add(record.ref);
    }
    if (record.fit !== void 0) {
      if (!FITTABLE_TYPES.includes(record.type)) problems.push(`${at}: fit is for venues, festivals and organizations`);
      if (!FITS.includes(record.fit?.fit)) problems.push(`${at}: fit.fit must be one of ${FITS.join(", ")}`);
      if (!record.fit?.style && !plan.style) problems.push(`${at}: fit without a style (give plan.style or fit.style)`);
    }
    let listsOk = true;
    for (const key of ["attempts", "organizers", "venues", "organizations", "festivals"]) {
      if (record[key] !== void 0 && !Array.isArray(record[key])) {
        problems.push(`${at}: ${key} must be an array`);
        listsOk = false;
      }
    }
    if (!listsOk) return;
    for (const [j, attempt] of (record.attempts ?? []).entries()) {
      if (!ALL_SOURCES.includes(attempt?.source)) problems.push(`${at}.attempts[${j}]: source must be one of ${ALL_SOURCES.join(", ")}`);
      if (!OUTCOMES.includes(attempt?.outcome)) problems.push(`${at}.attempts[${j}]: outcome must be one of ${OUTCOMES.join(", ")}`);
    }
    if (record.edition !== void 0 && record.type !== "festival") problems.push(`${at}: edition is for festivals`);
  });
  if (problems.length) throw new PlanError(`Invalid plan:
  ${problems.join("\n  ")}`);
  return plan;
}
function editionProblem(edition) {
  const year = Number(edition.year);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return `ann\xE9e invalide (${JSON.stringify(edition.year)})`;
  for (const field of ["start_date", "end_date", "application_deadline"]) {
    if (!blank(edition[field]) && !validDate(edition[field])) return `${field} invalide (${JSON.stringify(edition[field])}, attendu AAAA-MM-JJ)`;
  }
  return null;
}
var Interrupt = class extends Error {
};
async function outage(read) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Interrupt) throw error;
    throw new Interrupt(error instanceof Error ? error.message : String(error));
  }
}
function classify(error) {
  if (error instanceof LoonApiError && error.status !== null && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429) {
    return error.errors.length ? `${error.message} \u2014 ${error.errors.join("; ")}` : error.message;
  }
  throw new Interrupt(error instanceof Error ? error.message : String(error));
}
async function applyPlan(client, plan, options) {
  const { groupId } = options;
  const g = (suffix) => `/v1/groups/${groupId}${suffix}`;
  const vocabulary = await fetchVocabulary(client);
  const styleInput = options.style ?? plan.style ?? null;
  const style = styleInput ? canonicalGenre(styleInput, vocabulary) : null;
  if (styleInput && !style) throw new PlanError(`Unknown style "${styleInput}" \u2014 it must be a genre of \`loon genres list\``);
  for (const [i, record] of plan.records.entries()) {
    if (record.fit?.style && !canonicalGenre(record.fit.style, vocabulary)) throw new PlanError(`records[${i}]: unknown fit.style "${record.fit.style}"`);
  }
  const recap = {
    group_id: groupId,
    style,
    created: [],
    enriched: [],
    unchanged: [],
    read_only: [],
    to_arbitrate: [],
    divergences: [],
    refused: [],
    genres_dropped: [],
    phones_dropped: [],
    unknown_fields: [],
    links: [],
    links_skipped: [],
    editions: [],
    editions_skipped: [],
    fits: 0,
    attempts: 0,
    attempts_already_known: 0,
    unreachable: [],
    errors: [],
    interrupted: null,
    run: null
  };
  const indexes = /* @__PURE__ */ new Map();
  const index = async (type) => {
    let found = indexes.get(type);
    if (!found) {
      found = new MatchIndex(type, await outage(() => listRecords(client, groupId, type)));
      indexes.set(type, found);
    }
    return found;
  };
  const resolved = /* @__PURE__ */ new Map();
  const unwritten = /* @__PURE__ */ new Map();
  const taken = /* @__PURE__ */ new Map();
  try {
    for (const type of ENTITY_TYPES) {
      for (const record of plan.records.filter((r) => r.type === type)) {
        const idx = await index(type);
        const built = buildPayload(type, record.fields ?? {}, vocabulary);
        const payload = built.payload;
        const label = { type, ...record.ref ? { ref: record.ref } : {}, name: String(payload.name ?? record.fields?.name ?? `#${record.loon_id}`), city: payload.city ?? null };
        const dropped = built.droppedGenres.length ? { ...label, genres: built.droppedGenres } : null;
        const unknown = built.unknownFields.length ? { ...label, fields: built.unknownFields } : null;
        if (dropped) recap.genres_dropped.push(dropped);
        const phone = built.droppedPhone ? { ...label, phone: built.droppedPhone } : null;
        if (phone) recap.phones_dropped.push(phone);
        if (unknown) recap.unknown_fields.push(unknown);
        const fitLabel = record.fit?.fit;
        const styleGenre = record.fit?.style ? canonicalGenre(record.fit.style, vocabulary) : style;
        let existing = null;
        let method = "new";
        if (record.loon_id !== void 0) {
          existing = idx.byId.get(record.loon_id) ?? null;
          if (!existing) {
            recap.refused.push({ ...label, reason: `loon_id ${record.loon_id} introuvable dans le groupe` });
            unwritten.set(record, "introuvable");
            continue;
          }
          method = "loon_id";
        } else if (!record.new) {
          if (!payload.name) {
            recap.refused.push({ ...label, reason: "sans nom" });
            unwritten.set(record, "sans nom");
            continue;
          }
          const decision = idx.match(payload);
          if (decision.decision === "arbitrate") {
            recap.to_arbitrate.push({ ...label, reason: decision.reason, candidates: decision.candidates.map(brief) });
            unwritten.set(record, "\xE0 arbitrer");
            continue;
          }
          if (decision.decision === "match") {
            existing = decision.record;
            method = decision.method;
          }
        }
        if (existing) {
          for (const entry of [label, dropped, unknown, phone]) {
            if (!entry) continue;
            entry.name = String(existing.name ?? entry.name);
            entry.city = existing.city ?? entry.city ?? null;
          }
          const key = `${type}:${existing.id}`;
          if (taken.has(key) && record.loon_id === void 0) {
            recap.to_arbitrate.push({ ...label, reason: `d\xE9j\xE0 rapproch\xE9e de \xAB ${taken.get(key)} \xBB dans ce plan : doublon ?`, candidates: [brief(existing)] });
            unwritten.set(record, "\xE0 arbitrer");
            continue;
          }
          taken.set(key, label.name);
          const different = divergences(existing, payload);
          if (Object.keys(different).length) recap.divergences.push({ ...label, loon_id: existing.id, fields: different });
          if (isReadOnly(existing)) {
            recap.read_only.push({ ...label, loon_id: existing.id, owner_group_name: existing.owner_group_name ?? null });
            unwritten.set(record, "lecture seule");
            continue;
          }
          const fill = complement(existing, payload);
          if (FIELDS[type].includes("genres") && blank(existing.genres) && styleGenre && fitLabel && HUMAN_FITS.has(fitLabel)) {
            const genres = fill.genres ?? [];
            fill.genres = genres.includes(styleGenre) ? genres : [...genres, styleGenre];
          }
          if (Object.keys(fill).length === 0) {
            recap.unchanged.push({ ...label, loon_id: existing.id, matched_by: method });
            resolved.set(record, { type, plan: record, label, loonId: existing.id, record: existing, created: false });
            continue;
          }
          try {
            const updated = await client.patch(g(`/${RESOURCE_PATHS[type].path}/${existing.id}`), fill);
            const before = Object.fromEntries(Object.keys(fill).map((k) => [k, existing[k] ?? null]));
            Object.assign(existing, updated?.[RESOURCE_PATHS[type].itemKey] ?? fill);
            idx.add(existing);
            recap.enriched.push({ ...label, loon_id: existing.id, matched_by: method, fields: Object.keys(fill).sort(), before });
          } catch (error) {
            recap.errors.push({ what: `${type} ${existing.id} (${label.name})`, error: classify(error) });
          }
          resolved.set(record, { type, plan: record, label, loonId: existing.id, record: existing, created: false });
          continue;
        }
        if (fitLabel && NOT_CREATED_FITS.has(fitLabel)) {
          recap.refused.push({ ...label, reason: fitLabel === "closed" ? "ferm\xE9 : pas cr\xE9\xE9 dans Loon" : "hors genre : pas cr\xE9\xE9 dans Loon" });
          unwritten.set(record, fitLabel === "closed" ? "ferm\xE9e" : "hors genre");
          continue;
        }
        if (type === "contact" && !["email", "phone", "instagram_handle", "facebook_url"].some((f) => !blank(payload[f]))) {
          recap.refused.push({ ...label, reason: "ni email, ni t\xE9l\xE9phone, ni r\xE9seau : Loon refuse un contact sans canal" });
          unwritten.set(record, "sans canal");
          continue;
        }
        const body = { ...payload, status: type === "organization" ? "active" : "to_verify" };
        if (FIELDS[type].includes("genres") && styleGenre && fitLabel && HUMAN_FITS.has(fitLabel)) {
          const genres = body.genres ?? [];
          if (!genres.includes(styleGenre)) body.genres = [...genres, styleGenre];
        }
        try {
          const created = await client.post(g(`/${RESOURCE_PATHS[type].path}`), body);
          const row = created?.[RESOURCE_PATHS[type].itemKey];
          if (!row || typeof row.id !== "number") throw new Interrupt(`no id in the answer to the ${type} create`);
          idx.add(row);
          taken.set(`${type}:${row.id}`, label.name);
          recap.created.push({ ...label, loon_id: row.id });
          resolved.set(record, { type, plan: record, label, loonId: row.id, record: row, created: true });
        } catch (error) {
          if (error instanceof Interrupt) throw error;
          recap.errors.push({ what: `${type} ${label.name}`, error: classify(error) });
          unwritten.set(record, "refus\xE9e par Loon");
        }
      }
    }
    for (const entry of resolved.values()) {
      const edition = entry.plan.edition;
      if (entry.type !== "festival" || !edition) continue;
      const problem = editionProblem(edition);
      if (problem) {
        recap.editions_skipped.push({ festival: entry.label.name, reason: problem });
        continue;
      }
      const year = Number(edition.year);
      const wanted = Object.fromEntries(["start_date", "end_date", "application_deadline"].filter((f) => !blank(edition[f])).map((f) => [f, edition[f]]));
      const path = g(`/booking_festivals/${entry.loonId}/editions`);
      try {
        const existing = entry.created ? [] : (await client.get(path))?.editions ?? [];
        const same = existing.find((e) => Number(e.year) === year);
        if (same) {
          const missing = Object.fromEntries(Object.entries(wanted).filter(([k]) => blank(same[k])));
          if (Object.keys(missing).length) {
            await client.patch(`${path}/${same.id}`, missing);
            recap.editions.push({ festival: entry.label.name, loon_id: Number(same.id), year, action: "completed" });
          }
        } else {
          const created = await client.post(path, { year, ...wanted });
          if (typeof created?.edition?.id !== "number") throw new Interrupt(`no id in the answer to the edition ${year} create of ${entry.label.name}`);
          recap.editions.push({ festival: entry.label.name, loon_id: created.edition.id, year, action: "created" });
        }
      } catch (error) {
        if (error instanceof Interrupt) throw error;
        recap.errors.push({ what: `\xE9dition ${year} de ${entry.label.name}`, error: classify(error) });
      }
    }
    await applyLinks(client, groupId, plan, resolved, unwritten, index, recap);
    const fits = [...resolved.values()].filter((e) => e.plan.fit && FITTABLE_TYPES.includes(e.type)).map((e) => ({
      fittable_type: e.type,
      fittable_id: e.loonId,
      style: e.plan.fit.style ? canonicalGenre(e.plan.fit.style, vocabulary) : style,
      fit: e.plan.fit.fit,
      ...e.plan.fit.reason ? { reason: e.plan.fit.reason } : {}
    }));
    for (let i = 0; i < fits.length; i += 500) {
      try {
        await client.request("PUT", g("/booking_style_fits"), { body: { fits: fits.slice(i, i + 500) } });
        recap.fits += fits.slice(i, i + 500).length;
      } catch (error) {
        if (error instanceof Interrupt) throw error;
        recap.errors.push({ what: "pertinences (style_fits)", error: classify(error) });
      }
    }
    const known = /* @__PURE__ */ new Set();
    const attemptKey = (type, id, a) => `${type}:${id}:${a.source}:${a.outcome}:${String(a.url ?? "").trim().slice(0, 1e3)}`;
    for (const type of ENTITY_TYPES) {
      const ids = [...resolved.values()].filter((e) => e.type === type && !e.created && (e.plan.attempts ?? []).length > 0).map((e) => e.loonId);
      if (!ids.length) continue;
      for (const [id, list] of await outage(() => fetchAttempts(client, groupId, type, ids))) for (const a of list) known.add(attemptKey(type, id, a));
    }
    const planned = [...resolved.values()].flatMap(
      (e) => (e.plan.attempts ?? []).map((a) => ({
        researchable_type: e.type,
        researchable_id: e.loonId,
        source: a.source,
        outcome: a.outcome,
        ...String(a.url ?? "").trim() ? { url: String(a.url).trim().slice(0, 1e3) } : {},
        ...a.note ? { note: a.note } : {}
      }))
    );
    const attempts = planned.filter((a) => {
      const key = attemptKey(a.researchable_type, a.researchable_id, a);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    recap.attempts_already_known = planned.length - attempts.length;
    for (let i = 0; i < attempts.length; i += 500) {
      try {
        await client.post(g("/booking_research_attempts"), { attempts: attempts.slice(i, i + 500) });
        recap.attempts += attempts.slice(i, i + 500).length;
      } catch (error) {
        if (error instanceof Interrupt) throw error;
        recap.errors.push({ what: "tentatives (research_attempts)", error: classify(error) });
      }
    }
    const researched = [...resolved.values()].filter((e) => (e.plan.attempts ?? []).length > 0);
    for (const type of ENTITY_TYPES) {
      const entries = researched.filter((e) => e.type === type);
      if (!entries.length) continue;
      const byId = await outage(() => fetchAttempts(client, groupId, type, entries.map((e) => e.loonId)));
      for (const entry of entries) {
        const failed = failedSources(byId.get(entry.loonId) ?? [], (options.now ?? (() => /* @__PURE__ */ new Date()))());
        if (failed.length >= UNREACHABLE_AFTER) recap.unreachable.push({ ...entry.label, loon_id: entry.loonId, failed_sources: failed });
      }
    }
  } catch (error) {
    if (!(error instanceof Interrupt)) throw error;
    recap.interrupted = error.message;
  }
  if (options.runId) {
    const stats = {
      created: recap.created.length,
      enriched: recap.enriched.length,
      unchanged: recap.unchanged.length,
      to_arbitrate: recap.to_arbitrate.length,
      read_only: recap.read_only.length,
      refused: recap.refused.length,
      divergences: recap.divergences.length,
      links: recap.links.length,
      editions: recap.editions.length,
      fits: recap.fits,
      attempts: recap.attempts,
      unreachable: recap.unreachable.length,
      errors: recap.errors.length
    };
    try {
      const body = { stats };
      if (!recap.interrupted) {
        body.finished_at = (options.now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
        if (plan.run?.sources) body.sources = plan.run.sources;
      }
      const run = await client.patch(g(`/booking_search_runs/${options.runId}`), body);
      recap.run = run?.search_run ?? null;
    } catch (error) {
      recap.errors.push({ what: `run ${options.runId}`, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return recap;
}
async function applyLinks(client, groupId, plan, resolved, unwritten, index, recap) {
  const g = (suffix) => `/v1/groups/${groupId}${suffix}`;
  const byRef = new Map(plan.records.filter((r) => r.ref).map((r) => [r.ref, r]));
  const target = async (ref, type) => {
    if (typeof ref === "number") {
      const record = (await index(type)).byId.get(ref);
      if (!record) return { reason: `${type} ${ref} introuvable dans le groupe`, name: `#${ref}` };
      if (isReadOnly(record)) return { reason: "fiche partag\xE9e ou publique, en lecture seule", name: record.name };
      const known = [...resolved.values()].find((e) => e.type === type && e.loonId === ref);
      return known ?? { type, plan: { type }, label: { type, name: record.name }, loonId: ref, record, created: false };
    }
    let planRecord = byRef.get(ref);
    if (!planRecord) {
      const wanted = normText(ref);
      const named = plan.records.filter((r) => r.type === type && normText(r.fields?.name) === wanted);
      if (named.length === 1) planRecord = named[0];
      else if (named.length === 0) {
        const hits = [...(await index(type)).byId.values()].filter((r) => nameKey(r.name) === nameKey(ref));
        if (hits.length === 1) return target(hits[0].id, type);
        return { reason: hits.length ? `plusieurs ${type}s Loon nomm\xE9es \xAB ${ref} \xBB` : `\xAB ${ref} \xBB introuvable (ni ref du plan, ni nom exact)`, name: ref };
      } else {
        return { reason: `plusieurs ${type}s du plan nomm\xE9es \xAB ${ref} \xBB`, name: ref };
      }
    }
    if (planRecord.type !== type) return { reason: `\xAB ${ref} \xBB est un ${planRecord.type}, pas un ${type}`, name: ref };
    const entry = resolved.get(planRecord);
    if (!entry) return { reason: `non \xE9crite (${unwritten.get(planRecord) ?? "inconnue"})`, name: String(planRecord.fields?.name ?? ref) };
    return entry;
  };
  const link = async (kind, from, ref, type, write) => {
    const to = await target(ref, type);
    if (!("loonId" in to)) {
      recap.links_skipped.push({ link: kind, from: from.label.name, to: to.name, reason: to.reason });
      return;
    }
    try {
      const skipped = await write(to);
      if (skipped === "") return;
      if (skipped) recap.links_skipped.push({ link: kind, from: from.label.name, to: to.label.name, reason: skipped });
      else recap.links.push({ link: kind, from: from.label.name, to: to.label.name });
    } catch (error) {
      if (error instanceof Interrupt) throw error;
      recap.errors.push({ what: `lien ${kind} ${from.label.name} \u2192 ${to.label.name}`, error: classify(error) });
    }
  };
  const ids = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "number") : [];
  const organizes = async (venue, org) => {
    if (ids(venue.record.organizer_ids).includes(org.loonId)) return "";
    await client.post(g(`/booking_venues/${venue.loonId}/organizers`), { organization_id: org.loonId });
    venue.record.organizer_ids = [...ids(venue.record.organizer_ids), org.loonId];
    return null;
  };
  for (const entry of resolved.values()) {
    const p = entry.plan;
    if (entry.type === "venue" || entry.type === "festival") {
      if (p.operator !== void 0) {
        const field = entry.type === "venue" ? "booking_organization_id" : "organization_id";
        await link(entry.type === "venue" ? "exploitant" : "organisateur", entry, p.operator, "organization", async (org) => {
          const current = entry.record[field];
          if (current === org.loonId) return "";
          if (!blank(current)) return "a d\xE9j\xE0 une autre orga (Loon garde la sienne)";
          await client.patch(g(`/${RESOURCE_PATHS[entry.type].path}/${entry.loonId}`), { booking_organization_id: org.loonId });
          entry.record[field] = org.loonId;
          return null;
        });
      }
    }
    if (entry.type === "venue") {
      for (const ref of p.organizers ?? []) await link("organise dans", entry, ref, "organization", (org) => organizes(entry, org));
    }
    if (entry.type === "organization") {
      for (const ref of p.venues ?? []) await link("organise dans", entry, ref, "venue", (venue) => organizes(venue, entry));
    }
    if (entry.type === "contact") {
      const orgs = [...p.organization !== void 0 ? [p.organization] : [], ...p.organizations ?? []];
      for (const ref of orgs) {
        await link("orga", entry, ref, "organization", async (org) => {
          const contact = entry.record;
          if (contact.organization_id === org.loonId || ids(contact.organization_ids).includes(org.loonId)) return "";
          if (blank(contact.organization_id) && blank(org.record.primary_contact_id)) {
            await client.patch(g(`/booking_contacts/${entry.loonId}`), { organization_id: org.loonId });
            contact.organization_id = org.loonId;
            org.record.primary_contact_id = entry.loonId;
          } else {
            await client.post(g(`/booking_contacts/${entry.loonId}/organizations`), { organization_id: org.loonId });
            contact.organization_ids = [...ids(contact.organization_ids), org.loonId];
          }
          return null;
        });
      }
      for (const ref of p.venues ?? []) {
        await link("salle", entry, ref, "venue", async (venue) => {
          if (ids(entry.record.venue_ids).includes(venue.loonId)) return "";
          await client.post(g(`/booking_contacts/${entry.loonId}/venues`), { venue_id: venue.loonId });
          entry.record.venue_ids = [...ids(entry.record.venue_ids), venue.loonId];
          return null;
        });
      }
      for (const ref of p.festivals ?? []) {
        await link("festival", entry, ref, "festival", async (festival) => {
          const current = festival.record.contact_id;
          if (current === entry.loonId) return "";
          if (!blank(current)) return "le festival a d\xE9j\xE0 un contact principal dans Loon";
          await client.patch(g(`/booking_festivals/${festival.loonId}`), { contact_id: entry.loonId });
          festival.record.contact_id = entry.loonId;
          return null;
        });
      }
    }
  }
}

// src/search/http.ts
var RESEARCH_USER_AGENT = "LoonResearch/1.0";
var Blocked = class extends Error {
  constructor(message) {
    super(message);
    this.name = "Blocked";
  }
};
var realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var BLOCKING_STATUSES = /* @__PURE__ */ new Set([401, 403, 406, 408, 425, 429]);
async function getPage(io, url, options = {}) {
  const headers = {
    "User-Agent": RESEARCH_USER_AGENT,
    "Accept-Language": "fr,en;q=0.8,nl;q=0.6",
    ...options.headers
  };
  let body;
  if (options.form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(options.form).toString();
  }
  let response;
  try {
    response = await io.fetch(url, {
      method: options.form ? "POST" : "GET",
      headers,
      body,
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs ?? 25e3)
    });
  } catch (error) {
    const reason = error instanceof Error ? error.cause instanceof Error ? error.cause.message : error.message : String(error);
    throw new Blocked(reason);
  }
  if (BLOCKING_STATUSES.has(response.status) || response.status >= 500) {
    throw new Blocked(`HTTP ${response.status}`);
  }
  let text = "";
  try {
    text = await readCapped(response, options.maxBytes ?? 2e6);
  } catch (error) {
    throw new Blocked(error instanceof Error ? error.message : String(error));
  }
  return { status: response.status, url: response.url || url, body: text, contentType: response.headers.get("content-type") ?? "" };
}
async function readCapped(response, max) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = max - size;
    parts.push(value.length > room ? value.subarray(0, room) : value);
    size += Math.min(value.length, room);
  }
  if (size >= max) await reader.cancel().catch(() => {
  });
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    buffer.set(part, offset);
    offset += part.length;
  }
  return new TextDecoder("utf-8").decode(buffer);
}
var HttpError = class extends Error {
  status;
  constructor(url, status) {
    super(`${url}: HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
  }
};
async function getJson(io, url, { retries = 2, pauseMs = 2e3 } = {}) {
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let page2;
    try {
      page2 = await getPage(io, url, { maxBytes: 2e7, headers: { Accept: "application/json" } });
    } catch (error) {
      if (!(error instanceof Blocked)) throw error;
      last = error;
      if (attempt < retries) await io.sleep(pauseMs * (attempt + 1));
      continue;
    }
    if (page2.status !== 200) throw new HttpError(url, page2.status);
    return JSON.parse(page2.body);
  }
  throw new Blocked(last?.message ?? "no answer");
}

// src/search/crawl.ts
var MAX_PAGES = 6;
var SUBPAGE_PAUSE_MS = 200;
var RE_MAIL = /[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g;
var RE_MAIL_AT = /([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\[arobase\]|\(arobase\)|\s+at\s+)\s*([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)\s*(?:\[dot\]|\(dot\)|\.)\s*([a-zA-Z]{2,})/g;
var RE_CONTACT_LINK = /contact|kontakt|contacto|over-?ons|about|a-?propos|info|colofon|impressum|mentions|legal|team|wie-?zijn|qui-?sommes|booking|boeken|programmatie|organisatie|verhuur|locatie|bereikbaarheid|route|adres/i;
var RE_AGENDA_LINK = /agenda|programma|programme|concert|events?|calendar|kalender|shows?|gigs/i;
var JUNK_MAIL = new RegExp(
  String.raw`\.(png|jpe?g|gif|svg|webp|css|js)$|^(example|email|name|naam|nom|you|your|no-?reply|donotreply|postmaster|abuse|privacy|dpo|rgpd|avg|` + String.raw`webmaster|wordpress|sentry|admin|support|facturen?|factuur|invoices?|billing|boekhouding|` + String.raw`administratie|compta|comptabilite|vacature|vacatures|jobs?|recrutement|sollicitatie|tickets?|` + String.raw`kassa|billetterie|ticketing|verhuur|press|pers|presse|digipost|marketing|communicatie|` + String.raw`communication|nieuwsbrief|newsletter|reserveringen?|horeca)@|` + String.raw`@(example|sentry|wixpress|sentry-next|godaddy|domain|email|yourdomain|voorbeeld|mysite)\.`,
  "i"
);
var RE_ROLE_MAIL = /^(info|contact|hello|hallo|bonjour|mail|office|welkom|algemeen)@/i;
var SKIP_SOCIAL = /share|sharer|intent|plugins|dialog|tr\?|login|privacy|policies|\/p\/|\/reel\/|\/events?\/\d/i;
var RE_ZIP_NL = String.raw`\d{4}\s?[A-Z]{2}`;
var UPPER = "A-Z\xC0-\xDD";
var RE_ADDRESS = new RegExp(
  String.raw`(?<street>[${UPPER}][\p{L}\p{N}_'’.\- ]{2,40}?\s\d{1,4}[a-zA-Z]?(?:[-/]\d+)?)\s*[,|·•–\-\n]?\s*` + String.raw`(?<zip>${RE_ZIP_NL}|\d{4,5})\s+(?<city>[${UPPER}][\p{L}\p{N}_'’\-]+(?: [${UPPER}][\p{L}\p{N}_'’\-]+)?)` + String.raw`|(?<street2>\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.|boulevard|bd|place|quai|impasse|allée|` + String.raw`chemin|route|cours)\b[\p{L}\p{N}_'’.\- ]{2,50}?)\s*[,|·•–\-\n]?\s*(?<zip2>\d{5})\s+` + String.raw`(?<city2>[${UPPER}][\p{L}\p{N}_'’\-]+(?: [${UPPER}][\p{L}\p{N}_'’\-]+)?)`,
  "u"
);
var RE_DATE_WORD = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])(jan|feb|fév|fev|mar|mrt|apr|avr|may|mei|mai|jun|juin|jul|juil|aug|aoû|aou|sep|sept|oct|okt|nov|dec|déc` + String.raw`|january|february|march|april|june|july|august|september|october|november|december` + String.raw`|janvier|février|mars|avril|juillet|août|septembre|octobre|novembre|décembre` + String.raw`|januari|februari|maart|augustus|oktober` + String.raw`|mon|tue|wed|thu|fri|sat|sun|lun|mer|jeu|ven|sam|dim` + String.raw`|monday|tuesday|wednesday|thursday|friday|saturday|sunday` + String.raw`|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag` + String.raw`|posted|published|start|doors|open|uur|tickets?|deur|aanvang)(?![\p{L}\p{N}_])`,
  "iu"
);
var ZIP_PATTERNS = {
  NL: String.raw`\d{4}\s?[A-Z]{2}`,
  FR: String.raw`\d{5}`,
  ES: String.raw`\d{5}`,
  IT: String.raw`\d{5}`,
  DE: String.raw`\d{5}`,
  BE: String.raw`\d{4}`,
  CH: String.raw`\d{4}`,
  LU: String.raw`\d{4}`,
  AT: String.raw`\d{4}`,
  PT: String.raw`\d{4}(-\d{3})?`
};
var STYLE_KEYWORDS = {
  metal: ["metal", "metalcore", "deathcore", "black metal", "death metal", "doom", "sludge", "thrash", "grindcore", "hardcore", "stoner", "heavy", "post-metal", "punk"],
  rock: ["rock", "punk", "garage", "indie", "grunge", "stoner", "psych", "noise", "alternative"],
  punk: ["punk", "hardcore", "oi!", "crust", "ska-punk", "garage"],
  hardcore: ["hardcore", "metalcore", "punk", "beatdown", "powerviolence"]
};
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "\xA9",
  reg: "\xAE",
  hellip: "\u2026",
  ndash: "\u2013",
  mdash: "\u2014",
  laquo: "\xAB",
  raquo: "\xBB",
  rsquo: "\u2019",
  lsquo: "\u2018",
  ldquo: "\u201C",
  rdquo: "\u201D",
  euro: "\u20AC",
  middot: "\xB7",
  bull: "\u2022",
  agrave: "\xE0",
  aacute: "\xE1",
  acirc: "\xE2",
  auml: "\xE4",
  ccedil: "\xE7",
  egrave: "\xE8",
  eacute: "\xE9",
  ecirc: "\xEA",
  euml: "\xEB",
  icirc: "\xEE",
  iuml: "\xEF",
  ocirc: "\xF4",
  ouml: "\xF6",
  ugrave: "\xF9",
  uacute: "\xFA",
  ucirc: "\xFB",
  uuml: "\xFC",
  szlig: "\xDF",
  Agrave: "\xC0",
  Eacute: "\xC9",
  Egrave: "\xC8",
  Ecirc: "\xCA",
  Ccedil: "\xC7",
  Ouml: "\xD6",
  Uuml: "\xDC",
  Auml: "\xC4",
  commat: "@",
  period: "."
};
function decodeEntities2(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 1114111 ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}
var SKIP_TAGS = /* @__PURE__ */ new Set(["script", "style", "noscript", "template", "svg"]);
var BREAK_TAGS = /* @__PURE__ */ new Set(["br", "p", "div", "li", "address", "tr", "td"]);
function parseAttributes(raw) {
  const attrs = {};
  for (const m of raw.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs[m[1].toLowerCase()] = decodeEntities2(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}
function parseHtml(html) {
  const page2 = { text: "", links: [], headings: [], ldJson: [], cfEmails: [], title: null, description: null, hasForm: false, hasTextarea: false };
  const text = [];
  let current = null;
  let inLink = false;
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let last = 0;
  const data = (chunk) => {
    if (!chunk) return;
    const decoded = decodeEntities2(chunk);
    text.push(decoded);
    const stripped = decoded.trim();
    if (!stripped) return;
    if (inLink && page2.links.length) page2.links[page2.links.length - 1][1] += stripped;
    if (current === "title") page2.title ??= stripped.slice(0, 150);
    else if (current && /^h[1-4]$/.test(current) && stripped.length > 2 && stripped.length < 90) page2.headings.push(stripped);
  };
  let m;
  while ((m = token.exec(html)) !== null) {
    data(html.slice(last, m.index));
    last = token.lastIndex;
    if (!m[2]) continue;
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (closing) {
      if (tag === "a") inLink = false;
      continue;
    }
    const attrs = parseAttributes(m[3] ?? "");
    if (attrs["data-cfemail"]) page2.cfEmails.push(attrs["data-cfemail"]);
    if (SKIP_TAGS.has(tag) && !/\/\s*$/.test(m[3] ?? "")) {
      const end = new RegExp(`</${tag}\\s*>`, "i");
      end.lastIndex = 0;
      const rest = html.slice(last);
      const close = end.exec(rest);
      const inner = close ? rest.slice(0, close.index) : rest;
      if (tag === "script" && (attrs.type ?? "").toLowerCase() === "application/ld+json") page2.ldJson.push(inner);
      last = close ? last + close.index + close[0].length : html.length;
      token.lastIndex = last;
      continue;
    }
    current = tag;
    if (tag === "a" && attrs.href) {
      inLink = true;
      page2.links.push([attrs.href, ""]);
    } else if (tag === "meta") {
      const name = (attrs.name ?? attrs.property ?? "").toLowerCase();
      if ((name === "description" || name === "og:description") && !page2.description) page2.description = (attrs.content ?? "").slice(0, 300);
    } else if (tag === "form") {
      page2.hasForm = true;
    } else if (tag === "textarea") {
      page2.hasTextarea = true;
    } else if (BREAK_TAGS.has(tag)) {
      text.push("\n");
    }
  }
  data(html.slice(last));
  page2.text = text.join("");
  return page2;
}
function decodeCfEmail(hex) {
  const key = parseInt(hex.slice(0, 2), 16);
  if (!Number.isFinite(key)) return "";
  let out = "";
  for (let i = 2; i + 1 < hex.length + 1; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    if (!Number.isFinite(byte)) return "";
    out += String.fromCharCode(byte ^ key);
  }
  return out;
}
function ldNodes(blocks) {
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (node && typeof node === "object") {
      const obj = node;
      out.push(obj);
      if ("@graph" in obj) walk(obj["@graph"]);
      for (const key of ["location", "organizer", "address"]) {
        if (obj[key] && typeof obj[key] === "object") walk(obj[key]);
      }
    }
  };
  for (const raw of blocks) {
    try {
      walk(JSON.parse(raw));
    } catch {
    }
  }
  return out;
}
function ldFields(blocks) {
  const fields = { emails: [], phones: [], social: [] };
  for (const node of ldNodes(blocks)) {
    if (node.email) fields.emails.push(String(node.email));
    if (node.telephone) fields.phones.push(String(node.telephone));
    const same = node.sameAs;
    for (const v of Array.isArray(same) ? same : same ? [same] : []) if (typeof v === "string") fields.social.push(v);
    const kinds = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    if (kinds.includes("PostalAddress") && node.streetAddress && !fields.address) {
      fields.address = {
        address: String(node.streetAddress),
        zip_code: node.postalCode ? String(node.postalCode) : null,
        city: node.addressLocality ? String(node.addressLocality) : null
      };
    }
    if (node.maximumAttendeeCapacity) fields.capacity = node.maximumAttendeeCapacity;
  }
  return fields;
}
function isAgenda(url) {
  try {
    const parts = new URL(url);
    return RE_AGENDA_LINK.test(`${parts.pathname} ${parts.hash.slice(1)}`);
  } catch {
    return false;
  }
}
function pickSocial(links, host) {
  const counts = /* @__PURE__ */ new Map();
  for (const link of links) {
    if (!link.toLowerCase().includes(host) || SKIP_SOCIAL.test(link)) continue;
    const key = link.includes("profile.php") ? link : link.split("?")[0];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [link, count] of counts) {
    if (count > bestCount) {
      best = link;
      bestCount = count;
    }
  }
  return best;
}
function linkPriority(url) {
  let path = "";
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return 2;
  }
  if (RE_AGENDA_LINK.test(path) && !RE_CONTACT_LINK.test(path)) return 3;
  if (/contact|kontakt|booking|boeken/.test(path)) return 0;
  if (RE_CONTACT_LINK.test(path)) return 1;
  return 2;
}
function usefulLinks(links, base) {
  const baseHost = siteParts(base)[0];
  const out = [];
  for (const [href, label] of links) {
    if (/^(mailto:|tel:|#|javascript:)/i.test(href)) continue;
    let target;
    try {
      target = new URL(href, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(target.protocol)) continue;
    if (target.hostname && baseHost !== target.hostname.toLowerCase().replace(/^www\./, "")) continue;
    target.hash = "";
    const probe = `${target.pathname} ${label}`;
    if (RE_CONTACT_LINK.test(probe) || RE_AGENDA_LINK.test(probe)) out.push(target.toString());
  }
  return [...new Set(out)];
}
function extractPage(html, url) {
  const parsed = parseHtml(html);
  const ld = ldFields(parsed.ldJson);
  const found = [];
  for (const [href] of parsed.links) if (/^mailto:/i.test(href)) found.push(href.slice(7));
  found.push(...parsed.text.match(RE_MAIL) ?? []);
  for (const [, user, domain, tld] of parsed.text.matchAll(RE_MAIL_AT)) found.push(`${user}@${domain}.${tld}`);
  for (const value of parsed.cfEmails) found.push(decodeCfEmail(value));
  found.push(...decodeEntities2(html.replace(/<!--[\s\S]*?-->/g, "")).match(RE_MAIL) ?? []);
  found.push(...ld.emails);
  const phones = parsed.links.filter(([href]) => /^tel:/i.test(href)).map(([href]) => {
    try {
      return decodeURIComponent(href.slice(4).split("?")[0]);
    } catch {
      return href.slice(4).split("?")[0];
    }
  }).concat(ld.phones);
  const social = parsed.links.map(([href]) => href).concat(ld.social);
  const agenda = isAgenda(url);
  let address = agenda ? null : ld.address ?? null;
  if (!address && !agenda) {
    const match = RE_ADDRESS.exec(parsed.text);
    if (match?.groups) {
      const g = match.groups;
      address = { address: (g.street ?? g.street2 ?? "").trim(), zip_code: g.zip ?? g.zip2 ?? null, city: g.city ?? g.city2 ?? null };
    }
  }
  let path = "";
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
  }
  const emails = [...new Set(found.map((e) => normEmail(e)).filter((e) => Boolean(e)))].sort();
  return {
    title: parsed.title,
    description: parsed.description,
    emails,
    phones: [...new Set(phones)].sort(),
    address,
    capacity: ld.capacity ?? null,
    facebook: pickSocial(social, "facebook.com"),
    instagram: pickSocial(social, "instagram.com"),
    form: parsed.hasForm && parsed.hasTextarea && RE_CONTACT_LINK.test(path),
    links: usefulLinks(parsed.links, url).sort((a, b) => linkPriority(a) - linkPriority(b)).slice(0, 40),
    text_sample: parsed.text.replace(/\s+/g, " ").toLowerCase().slice(0, 2e5),
    headings: parsed.headings.slice(0, 40)
  };
}
async function fetchPageSummary(io, url) {
  const response = await getPage(io, url, { timeoutMs: 15e3 });
  if (response.status !== 200) return { status: response.status, url: response.url, page: null };
  const isHtml = /html|xml/i.test(response.contentType) || response.body.slice(0, 2e3).includes("<");
  if (!isHtml) return { status: response.status, url: response.url, page: null };
  return { status: response.status, url: response.url, page: extractPage(response.body, response.url) };
}
async function crawlSite(io, website) {
  const pages = {};
  try {
    if (forbiddenUrl(website)) return { outcome: "blocked", detail: "domaine interdit", website, pages };
    let home;
    try {
      home = await fetchPageSummary(io, website);
    } catch (error) {
      if (error instanceof Blocked) return { outcome: "blocked", detail: error.message.slice(0, 200), website, pages };
      throw error;
    }
    if (home.status === 404 || home.status === 410) return { outcome: "not_found", detail: `HTTP ${home.status}`, website, pages };
    if (!home.page) return { outcome: "blocked", detail: `HTTP ${home.status}`, website, pages };
    pages[home.url] = home.page;
    const finalHost = (() => {
      try {
        return new URL(home.url).hostname;
      } catch {
        return "";
      }
    })();
    if (/facebook\.|instagram\./.test(finalHost)) return { outcome: "blocked", detail: "site redirig\xE9 vers un r\xE9seau", website, pages };
    for (const link of home.page.links.slice(0, MAX_PAGES - 1)) {
      try {
        const sub = await fetchPageSummary(io, link);
        if (sub.page) pages[sub.url] = sub.page;
      } catch {
      }
      await io.sleep(SUBPAGE_PAUSE_MS);
    }
    return { outcome: "ok", website, final_url: home.url, pages };
  } catch (error) {
    return { outcome: "blocked", detail: `${error instanceof Error ? error.name : "Error"}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200), website, pages };
  }
}
function styleWords(style) {
  const key = styleKey(style);
  return STYLE_KEYWORDS[key] ?? [key.replace(/-/g, " ")];
}
function countKeywords(text, style) {
  const counts = {};
  for (const word of styleWords(style)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const n = (text.match(new RegExp(`(?<![a-z])${escaped}(?![a-z])`, "g")) ?? []).length;
    if (n) counts[word] = n;
  }
  return counts;
}
function goodEmails(emails, website) {
  let keep = emails.filter((e) => !JUNK_MAIL.test(e));
  if (siteRoot(website)) {
    const own = keep.filter((e) => emailOnSite(e, website));
    keep = own.length ? own : keep.filter((e) => FREE_MAIL.has(e.split("@").pop() ?? ""));
  }
  return [...new Set(keep)].sort((a, b) => {
    const rank = emailRank(b) - emailRank(a);
    if (rank) return rank;
    const role = Number(!RE_ROLE_MAIL.test(a)) - Number(!RE_ROLE_MAIL.test(b));
    return role || a.localeCompare(b);
  });
}
function validAddress(address, place) {
  const street = address.address ?? "";
  const zip = address.zip_code ?? "";
  if (!street || RE_DATE_WORD.test(street) || isAgenda(address.url ?? "")) return false;
  if (!/[A-Za-zÀ-ÿ]{3}/.test(street)) return false;
  const pattern = ZIP_PATTERNS[normCountry(place.country) ?? ""];
  if (zip && !new RegExp(`^(?:${pattern ?? String.raw`\d{5}|\d{4}\s?[A-Z]{2}`})$`).test(zip)) return false;
  const city = cityKey(address.city);
  const wanted = cityKey(place.city);
  return !(city && wanted && !(city.startsWith(wanted) || wanted.startsWith(city)));
}
function summarizeCrawl(crawl, hint = {}) {
  const entries = Object.entries(crawl.pages);
  const base = {
    website: crawl.website,
    outcome: crawl.outcome,
    detail: crawl.detail ?? null,
    final_url: crawl.final_url ?? null,
    pages_read: entries.map(([url]) => url),
    title: null,
    description: null,
    emails: [],
    phone: null,
    phones_dropped: [],
    address: null,
    capacity: null,
    facebook_url: null,
    instagram_handle: null,
    contact_form_url: null,
    agenda_titles: [],
    keywords: null
  };
  if (crawl.outcome !== "ok" || entries.length === 0) return base;
  const website = crawl.final_url ?? crawl.website;
  const home = entries[0][1];
  base.title = home.title;
  base.description = home.description;
  const sourced = /* @__PURE__ */ new Map();
  for (const [url, page2] of entries) for (const email of page2.emails) if (!sourced.has(email)) sourced.set(email, url);
  const candidates = [...sourced].filter(([email, url]) => !isAgenda(url) || emailOnSite(email, website)).map(([email]) => email);
  base.emails = goodEmails(candidates, website).slice(0, 5).map((email) => ({ email, kind: emailKind(email), url: sourced.get(email) }));
  for (const [, page2] of entries) {
    for (const phone of page2.phones) {
      const normalized = normPhone(phone, hint.country);
      if (!normalized) {
        if (base.phones_dropped.length < 5 && !base.phones_dropped.includes(phone)) base.phones_dropped.push(phone);
      } else if (!base.phone) {
        base.phone = normalized;
      }
    }
  }
  const addressEntry = entries.find(([, page2]) => page2.address);
  if (addressEntry) {
    const block = { ...addressEntry[1].address, url: addressEntry[0] };
    if (validAddress(block, hint)) base.address = { address: block.address, zip_code: block.zip_code, city: block.city, url: block.url };
  }
  base.capacity = normInt(entries.find(([, page2]) => page2.capacity)?.[1].capacity ?? null);
  const facebook = entries.find(([, page2]) => page2.facebook)?.[1].facebook;
  base.facebook_url = facebook ? normFacebook(facebook) : null;
  const instagram = entries.find(([, page2]) => page2.instagram)?.[1].instagram;
  base.instagram_handle = instagram ? normInstagram(instagram) : null;
  base.contact_form_url = entries.find(([, page2]) => page2.form)?.[0] ?? null;
  const headings = [];
  for (const [url, page2] of entries) {
    let path = "";
    try {
      path = new URL(url).pathname;
    } catch {
    }
    if (RE_AGENDA_LINK.test(path)) headings.push(...page2.headings);
  }
  base.agenda_titles = [...new Set(headings)].slice(0, 25);
  if (hint.style) base.keywords = countKeywords(entries.map(([, page2]) => page2.text_sample).join(" "), hint.style);
  return base;
}

// src/search/geocode.ts
var NOMINATIM_PAUSE_MS = 1100;
var ALIAS_LANGS = ["name", "name:fr", "name:en", "name:nl", "name:de", "name:es", "name:it", "name:ca"];
function parseNominatim(result, zoneName, radiusKm = DEFAULT_RADIUS_KM) {
  const box = (result.boundingbox ?? []).map(Number);
  const details = result.namedetails ?? {};
  const country = (result.address?.country_code ?? "").toUpperCase() || null;
  const names = /* @__PURE__ */ new Set();
  for (const key of ALIAS_LANGS) if (details[key]) names.add(details[key]);
  if (result.name) names.add(result.name);
  const iso = country === "GB" ? "UK" : country;
  const place = (result.name ?? "").trim() || zoneName.trim().replace(/\s+/g, " ");
  return {
    name: zoneName.trim().replace(/\s+/g, " "),
    key: iso ? `${place} (${iso})` : place,
    display_name: result.display_name ?? null,
    country: iso,
    latitude: Number(result.lat),
    longitude: Number(result.lon),
    south: box.length === 4 ? box[0] : null,
    north: box.length === 4 ? box[1] : null,
    west: box.length === 4 ? box[2] : null,
    east: box.length === 4 ? box[3] : null,
    radius_km: radiusKm,
    names: [...names].sort()
  };
}
async function geocode(io, zoneName, radiusKm = DEFAULT_RADIUS_KM) {
  const query = new URLSearchParams({ q: zoneName, format: "jsonv2", limit: "1", addressdetails: "1", namedetails: "1", "accept-language": "fr" });
  await io.sleep(NOMINATIM_PAUSE_MS);
  const results = await getJson(io, `https://nominatim.openstreetmap.org/search?${query.toString()}`);
  if (!Array.isArray(results)) throw new Blocked("Nominatim: unexpected answer");
  return results.length ? parseNominatim(results[0], zoneName, radiusKm) : null;
}

// src/search/musicbrainz.ts
var API = "https://musicbrainz.org/ws/2";
var PAGE = 100;
var MUSICBRAINZ_PAUSE_MS = 1100;
var MAX_LOOKUPS = 120;
async function mbGet(io, path) {
  await io.sleep(MUSICBRAINZ_PAUSE_MS);
  return getJson(io, `${API}/${path}`, { retries: 3, pauseMs: 3e3 });
}
async function search(io, kind, query, maxPages = 4) {
  const key = kind === "place" ? "places" : "events";
  const items = [];
  let offset = 0;
  for (let page2 = 0; page2 < maxPages; page2++) {
    const q = new URLSearchParams({ query, fmt: "json", limit: String(PAGE), offset: String(offset) });
    const payload = await mbGet(io, `${kind}?${q.toString()}`);
    const batch = payload[key] ?? [];
    items.push(...batch);
    offset += PAGE;
    if (batch.length < PAGE || offset >= Number(payload.count ?? 0)) break;
  }
  return items;
}
function urlFields(relations) {
  const fields = {};
  for (const rel of relations ?? []) {
    const url = rel.url?.resource ?? "";
    if (rel.ended || !url) continue;
    if (url.includes("facebook.com")) fields.facebook_url ??= url;
    else if (url.includes("instagram.com")) fields.instagram_handle ??= url;
    else if (rel.type === "official homepage") fields.website ??= url;
  }
  return fields;
}
function placeCandidate(place, zone, relations) {
  const lat = place.coordinates?.latitude;
  const lon = place.coordinates?.longitude;
  const candidate = {
    type: "venue",
    name: place.name,
    address: place.address ?? null,
    city: place.area?.name ?? zone.name,
    country: zone.country,
    latitude: lat === void 0 ? null : Number(lat),
    longitude: lon === void 0 ? null : Number(lon),
    source_url: `https://musicbrainz.org/place/${place.id}`,
    ...urlFields(relations)
  };
  if (place["life-span"]?.ended) candidate.closed = "MusicBrainz : lieu ferm\xE9";
  return candidate;
}
function areaTerms(zone) {
  const names = /* @__PURE__ */ new Set([zone.name, ...zone.names]);
  return [...names].filter((n) => [...n].every((c) => c.codePointAt(0) < 592)).sort();
}
async function discoverPlaces(io, zone, maxLookups = MAX_LOOKUPS) {
  const seen = /* @__PURE__ */ new Map();
  for (const name of areaTerms(zone)) {
    for (const place of await search(io, "place", `type:venue AND area:"${name.replaceAll('"', "")}"`)) {
      if (!seen.has(place.id)) seen.set(place.id, place);
    }
  }
  const out = [];
  let count = 0;
  for (const place of seen.values()) {
    let relations;
    if (count++ < maxLookups) {
      try {
        relations = (await mbGet(io, `place/${place.id}?inc=url-rels&fmt=json`)).relations;
      } catch (error) {
        if (!(error instanceof Blocked || error instanceof HttpError)) throw error;
      }
    }
    out.push(placeCandidate(place, zone, relations));
  }
  return out;
}
async function discoverFestivals(io, zone) {
  const seen = /* @__PURE__ */ new Map();
  for (const name of areaTerms(zone)) {
    for (const event of await search(io, "event", `type:festival AND area:"${name.replaceAll('"', "")}"`)) {
      if (!seen.has(event.id)) seen.set(event.id, event);
    }
  }
  return festivalsFromEvents([...seen.values()], zone);
}
function festivalsFromEvents(events, zone) {
  const byName = /* @__PURE__ */ new Map();
  for (const event of events) {
    const base = event.name.replace(/\s*\b(19|20)\d{2}\b.*$/, "").trim() || event.name;
    const key = nameKey(base);
    if (!byName.has(key)) {
      byName.set(key, { type: "festival", name: base, country: zone.country, source_url: `https://musicbrainz.org/event/${event.id}` });
    }
  }
  return [...byName.values()];
}

// src/search/osm.ts
var OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
];
var RE_REMARK = /error|timed out|timeout|out of memory/i;
var AMENITIES = "music_venue|nightclub|arts_centre|events_venue|concert_hall";
function buildOverpassQuery(lat, lon, radiusM) {
  const around = `(around:${radiusM},${lat},${lon})`;
  return `[out:json][timeout:60];(nwr["amenity"~"^(${AMENITIES})$"]${around};nwr["live_music"="yes"]${around};nwr["building"="concert_hall"]${around};);out center tags;`;
}
async function queryMirrors(io, query, pauseMs = 1e3) {
  const errors = [];
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const page2 = await getPage(io, mirror, { form: { data: query }, timeoutMs: 9e4, maxBytes: 2e7 });
      let payload = null;
      if (page2.status === 200) {
        try {
          payload = JSON.parse(page2.body);
        } catch {
          payload = null;
        }
      }
      const remark = payload?.remark ?? "";
      if (payload && Array.isArray(payload.elements) && !RE_REMARK.test(remark)) return payload;
      errors.push(`${mirror}: ${remark || `HTTP ${page2.status}`}`);
    } catch (error) {
      errors.push(`${mirror}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await io.sleep(pauseMs);
  }
  throw new Blocked(errors.join("; "));
}
function streetAddress(tags) {
  return [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ") || null;
}
function fallbackCity(center, zone) {
  if (zone.south === null || zone.north === null || zone.west === null || zone.east === null) return null;
  if (center.lat === void 0 || center.lon === void 0) return null;
  const inside = zone.south <= center.lat && center.lat <= zone.north && zone.west <= center.lon && center.lon <= zone.east;
  return inside ? zone.name : null;
}
function parseOverpass(payload, zone) {
  const out = [];
  for (const element of payload.elements ?? []) {
    const tags = element.tags ?? {};
    if (!tags.name) continue;
    const center = element.center ?? element;
    out.push({
      type: "venue",
      name: tags.name,
      address: streetAddress(tags),
      zip_code: tags["addr:postcode"] ?? null,
      city: tags["addr:city"] ?? fallbackCity(center, zone),
      country: tags["addr:country"] ?? zone.country,
      website: tags.website ?? tags["contact:website"] ?? tags.url ?? null,
      email: tags.email ?? tags["contact:email"] ?? null,
      phone: tags.phone ?? tags["contact:phone"] ?? null,
      facebook_url: tags["contact:facebook"] ?? tags.facebook ?? null,
      instagram_handle: tags["contact:instagram"] ?? tags.instagram ?? null,
      capacity: tags.capacity ?? null,
      latitude: center.lat ?? null,
      longitude: center.lon ?? null,
      source_url: `https://www.openstreetmap.org/${element.type}/${element.id}`
    });
  }
  return out;
}
async function discoverOsm(io, zone) {
  const query = buildOverpassQuery(zone.latitude, zone.longitude, Math.round(zone.radius_km * 1e3));
  return parseOverpass(await queryMirrors(io, query), zone);
}

// src/search/vnpf.ts
var BASE = "https://vnpf.nl/leden/";
var RE_MEMBER = /<a href="([^"]+)" class="member(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/a>/g;
var RE_NAME = /<p class="fw-bold[^"]*">([\s\S]*?)<\/p>/;
var RE_CITY = /class="member__location">([\s\S]*?)</;
var RE_TAG = /<[^>]+>/g;
var RE_FESTIVAL = /\b(festival|fest|open air|festivals?)\b/i;
function unescapeHtml(text) {
  return text.replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function parseMembers(page2) {
  const members = [];
  for (const [, url, block] of page2.matchAll(RE_MEMBER)) {
    const name = RE_NAME.exec(block);
    if (!name) continue;
    const city = RE_CITY.exec(block);
    const label = unescapeHtml(name[1].replace(RE_TAG, "")).trim().replace(/^(.+),\s*(De|Het|The)$/, "$2 $1");
    const festival = RE_FESTIVAL.test(label) || RE_FESTIVAL.test(block.replace(RE_TAG, " "));
    members.push({
      type: festival ? "festival" : "venue",
      name: label,
      website: url,
      country: "NL",
      city: city ? unescapeHtml(city[1]).trim() : null,
      source_url: BASE
    });
  }
  return members;
}
async function fetchDirectory(io, maxPages = 30) {
  const members = [];
  for (let n = 1; n <= maxPages; n++) {
    const page2 = await getPage(io, n === 1 ? BASE : `${BASE}page/${n}/`);
    if (page2.status !== 200) break;
    const found = parseMembers(page2.body);
    if (found.length === 0) break;
    members.push(...found);
    await io.sleep(500);
  }
  if (members.length === 0) throw new Blocked("annuaire VNPF vide");
  return members;
}
async function discoverVnpf(io, zone, kind, geocodeCity) {
  if (zone.country !== "NL") return [];
  const zoneKeys = new Set([zone.name, ...zone.names].map(cityKey));
  const positions = /* @__PURE__ */ new Map();
  const out = [];
  for (const member of await fetchDirectory(io)) {
    if (member.type !== kind || !member.city) continue;
    const key = cityKey(member.city);
    if (zoneKeys.has(key)) {
      out.push(member);
      continue;
    }
    if (!positions.has(key)) {
      let position2 = null;
      try {
        position2 = await geocodeCity(`${member.city}, Nederland`);
      } catch (error) {
        if (!(error instanceof Blocked)) throw error;
      }
      positions.set(key, position2);
    }
    const position = positions.get(key);
    if (position && distanceKm(zone.latitude, zone.longitude, position.latitude, position.longitude) <= zone.radius_km) out.push(member);
  }
  return out;
}

// src/search/command.ts
var COVERAGE_DAYS = 90;
var CRAWL_WORKERS = 6;
var SEARCH_HELP = `loon search geocode <zone> [--radius <km>]
loon search discover <osm|musicbrainz|vnpf> --zone <zone> --style <genre> [--type venue|festival]
                     [--radius <km>] [--run <id>] [--force]
loon search crawl <url>... [--style <genre>] [--country <CC>] [--city <city>]
loon search match --file <candidates.json|-> [--style <genre>]
loon search apply --file <plan.json|-> [--run <id>] [--style <genre>]

The helpers of a venue / festival / organization / contact search; the search
memory lives in Loon (resources style-fits, research-attempts, search-runs).

geocode   The zone as Nominatim places it (centre, box, local names).
discover  Candidates of one source around the zone (OSM: venues; MusicBrainz:
          venues or festivals; VNPF: Dutch venues or festivals). The search is
          logged in a search run (--run <id> adds to it, else a new one is
          created: its id is in the output). A source already run "ok" on the
          same zone, style and type by anyone of the group within ${COVERAGE_DAYS} days is
          skipped (status "skipped", covered_by) unless --force. A source that
          does not answer is "blocked", never an error. Default radius ${DEFAULT_RADIUS_KM} km.
crawl     Reads each site (home + up to 5 contact / agenda pages) and prints
          ranked emails, phone (+CC), address (checked against --city and
          --country), socials, capacity, contact form, agenda titles and the
          style's keyword counts. Never writes anything.
match     Decides for each candidate (an array, or { candidates | records })
          against the group's records: new | match | arbitrate (with the
          candidates and the reason), plus for a match: read_only, fit for
          --style, missing fields, attempts and the next source to read,
          unreachable (3 distinct not_found sources).
apply     Writes a plan into Loon (see references/search-rules.md of the
          plugin): creates new records (status to_verify, organizations
          active), only fills the empty fields of existing ones, never their
          name / status / coordinates, never a shared or public record; links,
          festival editions, style fits, research attempts; closes the run
          (--run, or the plan's run_id) with its stats. Prints the recap.
          Doubtful matches are never written: they come back in to_arbitrate.
          A record new to Loon judged out or closed is not created.
`;
var SEARCH_OPTIONS = {
  zone: { type: "string" },
  style: { type: "string" },
  type: { type: "string" },
  radius: { type: "string" },
  run: { type: "string" },
  force: { type: "boolean" },
  country: { type: "string" },
  city: { type: "string" },
  file: { type: "string" }
};
var SOURCE_TYPES = {
  osm: ["venue"],
  musicbrainz: ["venue", "festival"],
  vnpf: ["venue", "festival"]
};
function positiveNumber(env, value, flag) {
  if (value === void 0) return void 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) env.fail(`${flag} expects a positive number, got "${value}"`);
  return n;
}
function runId(env, value) {
  if (value === void 0) return void 0;
  if (!/^\d+$/.test(value)) env.fail(`--run expects a numeric id, got "${value}"`);
  return Number(value);
}
async function geocodeZone(env, name, radiusKm) {
  let zone;
  try {
    zone = await geocode(env.io, name, radiusKm);
  } catch (error) {
    if (error instanceof Blocked) env.fail(`Nominatim does not answer (${error.message}) \u2014 try again in a moment`);
    throw error;
  }
  if (!zone) env.fail(`Unknown zone "${name}" \u2014 try a city name, e.g. "Rennes" or "Rennes, France"`);
  return zone;
}
async function runSearch(env, sub, args, values) {
  try {
    switch (sub) {
      case "geocode":
        return await cmdGeocode(env, args, values);
      case "discover":
        return await cmdDiscover(env, args, values);
      case "crawl":
        return await cmdCrawl(env, args, values);
      case "match":
        return await cmdMatch(env, values);
      case "apply":
        return await cmdApply(env, values);
      default:
        env.fail(sub === void 0 ? SEARCH_HELP : `Unknown subcommand "search ${sub}" (expected geocode | discover | crawl | match | apply)`);
    }
  } catch (error) {
    if (error instanceof PlanError) env.fail(error.message);
    throw error;
  }
}
async function cmdGeocode(env, args, values) {
  const name = args.join(" ").trim() || values.zone;
  if (!name) env.fail("Usage: loon search geocode <zone>");
  env.output(await geocodeZone(env, name, positiveNumber(env, values.radius, "--radius") ?? DEFAULT_RADIUS_KM));
}
async function cmdDiscover(env, args, values) {
  const source = args[0];
  if (!source || !(source in SOURCE_TYPES)) env.fail(`Usage: loon search discover <${Object.keys(SOURCE_TYPES).join("|")}> --zone <zone> --style <genre> [--type venue|festival]`);
  if (args.length > 1) env.fail(`Unexpected argument "${args[1]}"`);
  const type = values.type ?? "venue";
  if (!SOURCE_TYPES[source].includes(type)) env.fail(`${source} finds ${SOURCE_TYPES[source].join(" or ")}s, not ${values.type}s`);
  if (!values.zone?.trim()) env.fail("search discover needs --zone <zone>");
  if (!values.style?.trim()) env.fail("search discover needs --style <genre> (a genre of `loon genres list`)");
  const radiusKm = positiveNumber(env, values.radius, "--radius") ?? DEFAULT_RADIUS_KM;
  let run = runId(env, values.run);
  const client = env.client();
  const groupId = await env.groupId();
  const g = (suffix) => `/v1/groups/${groupId}${suffix}`;
  const style = canonicalGenre(values.style, await fetchVocabulary(client));
  if (!style) env.fail(`Unknown style "${values.style}" \u2014 it must be a genre of \`loon genres list\``);
  const zone = await geocodeZone(env, values.zone, radiusKm);
  let existingRun = null;
  if (run !== void 0) {
    existingRun = (await client.get(g(`/booking_search_runs/${run}`))).search_run;
    const same = existingRun.entity_type === type && existingRun.style === style && String(existingRun.zone_name ?? "").toLowerCase() === zone.key.toLowerCase();
    if (!same) {
      env.fail(
        `Run ${run} is a search of ${existingRun.entity_type}s ${existingRun.style} in "${existingRun.zone_name}", not ${type}s ${style} in "${zone.key}" \u2014 leave out --run to start a new one`
      );
    }
  }
  const since = new Date(env.now().getTime() - COVERAGE_DAYS * 864e5).toISOString();
  const recent = (await client.get(g("/booking_search_runs"), { zone_name: zone.key, style, entity_type: type, since, limit: 1e3 }))?.search_runs ?? [];
  const covering = recent.find((r) => r.sources?.[source] === "ok" && (r.radius_km ?? DEFAULT_RADIUS_KM) >= zone.radius_km);
  if (run === void 0) {
    const created = await client.post(g("/booking_search_runs"), {
      entity_type: type,
      style,
      zone_name: zone.key,
      latitude: zone.latitude,
      longitude: zone.longitude,
      radius_km: zone.radius_km
    });
    run = created.search_run.id;
  }
  const record = async (status2, stats) => {
    if (status2 !== "ok" && existingRun?.sources?.[source] === "ok") return;
    await client.patch(g(`/booking_search_runs/${run}`), { sources: { [source]: status2 }, ...stats ? { stats } : {} });
  };
  const zoneOut = { name: zone.name, key: zone.key, display_name: zone.display_name, country: zone.country, latitude: zone.latitude, longitude: zone.longitude, radius_km: zone.radius_km };
  if (source === "vnpf" && zone.country !== "NL") {
    await record("skipped");
    env.output({ run_id: run, source, type, style, zone: zoneOut, status: "skipped", detail: "VNPF lists Dutch members only", candidates: [], count: 0 });
    return;
  }
  if (covering && values.force !== true) {
    await record("skipped");
    env.output({
      run_id: run,
      source,
      type,
      style,
      zone: zoneOut,
      status: "skipped",
      covered_by: { run_id: covering.id, started_at: covering.started_at ?? null, user_id: covering.user_id ?? null },
      candidates: [],
      count: 0
    });
    return;
  }
  let candidates = [];
  let status = "ok";
  let detail = null;
  try {
    if (source === "osm") candidates = await discoverOsm(env.io, zone);
    else if (source === "musicbrainz") candidates = type === "festival" ? await discoverFestivals(env.io, zone) : await discoverPlaces(env.io, zone);
    else {
      candidates = await discoverVnpf(env.io, zone, type, async (city) => {
        const found = await geocode(env.io, city);
        return found ? { latitude: found.latitude, longitude: found.longitude } : null;
      });
    }
  } catch (error) {
    if (!(error instanceof Blocked)) throw error;
    status = "blocked";
    detail = error.message.slice(0, 300);
  }
  await record(status, { [`${source}_found`]: candidates.length });
  env.output({ run_id: run, source, type, style, zone: zoneOut, status, ...detail ? { detail } : {}, candidates, count: candidates.length });
}
async function cmdCrawl(env, urls, values) {
  if (urls.length === 0) env.fail("Usage: loon search crawl <url>... [--style <genre>] [--country <CC>] [--city <city>]");
  const results = new Array(urls.length);
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const i = next++;
      const site = await crawlSite(env.io, normWebsite(urls[i]) ?? urls[i]);
      results[i] = summarizeCrawl(site, { style: values.style, country: values.country, city: values.city });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CRAWL_WORKERS, urls.length) }, worker));
  env.output(results);
}
function matchItems(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
  const list = Array.isArray(raw) ? raw : Array.isArray(obj?.candidates) ? obj.candidates : Array.isArray(obj?.records) ? obj.records : null;
  if (!list) throw new PlanError('Expected an array of candidates, or { "candidates": [...] } / { "records": [...] }');
  const items = list.map((entry, i) => {
    if (!entry || typeof entry !== "object") throw new PlanError(`[${i}]: not an object`);
    const fields = entry.fields && typeof entry.fields === "object" ? entry.fields : entry;
    const type = entry.type ?? "venue";
    if (!ENTITY_TYPES.includes(type)) throw new PlanError(`[${i}]: type must be one of ${ENTITY_TYPES.join(", ")}`);
    if (blank(fields.name)) throw new PlanError(`[${i}]: a name is required`);
    return { ...typeof entry.ref === "string" ? { ref: entry.ref } : {}, type, fields };
  });
  return { items, style: typeof obj?.style === "string" ? obj.style : void 0 };
}
async function cmdMatch(env, values) {
  if (!values.file) env.fail("search match needs --file <candidates.json|->");
  const { items, style: fileStyle } = matchItems(await env.readJson(values.file));
  const client = env.client();
  const groupId = await env.groupId();
  const styleInput = values.style ?? fileStyle;
  let style = null;
  if (styleInput) {
    style = canonicalGenre(styleInput, await fetchVocabulary(client));
    if (!style) env.fail(`Unknown style "${styleInput}" \u2014 it must be a genre of \`loon genres list\``);
  }
  const types = new Set(items.map((i) => i.type));
  if (types.has("venue") || types.has("festival") || types.has("organization")) {
    types.add("organization");
    types.add("contact");
  }
  const records = /* @__PURE__ */ new Map();
  for (const type of types) records.set(type, await listRecords(client, groupId, type));
  const lookups = {
    organizations: new Map((records.get("organization") ?? []).map((r) => [r.id, r])),
    contacts: new Map((records.get("contact") ?? []).map((r) => [r.id, r]))
  };
  const indexes = new Map([...records].map(([type, list]) => [type, new MatchIndex(type, list)]));
  const decisions = items.map((item, index) => {
    const decision = indexes.get(item.type).match(item.fields);
    return { index, item, decision };
  });
  const matchedIds = /* @__PURE__ */ new Map();
  for (const { item, decision } of decisions) {
    if (decision.decision === "match") matchedIds.set(item.type, [...matchedIds.get(item.type) ?? [], decision.record.id]);
  }
  const fits = /* @__PURE__ */ new Map();
  const attempts = /* @__PURE__ */ new Map();
  for (const [type, ids] of matchedIds) {
    const own = ids.filter((id) => {
      const r = indexes.get(type).byId.get(id);
      return r && r.shared !== true && r.source !== "public";
    });
    if (style && FITTABLE_TYPES.includes(type)) fits.set(type, await fetchFits(client, groupId, type, own, style));
    attempts.set(type, await fetchAttempts(client, groupId, type, own));
  }
  const counts = { new: 0, match: 0, arbitrate: 0 };
  const out = decisions.map(({ index, item, decision }) => {
    counts[decision.decision]++;
    const base = {
      index,
      ...item.ref ? { ref: item.ref } : {},
      type: item.type,
      name: String(item.fields.name),
      city: item.fields.city ?? null,
      decision: decision.decision
    };
    if (decision.decision === "arbitrate") return { ...base, reason: decision.reason, candidates: decision.candidates.map(brief) };
    if (decision.decision === "new") return base;
    const record = decision.record;
    const readOnly = record.shared === true || record.source === "public";
    const missing = missingFields(item.type, record, lookups);
    return {
      ...base,
      loon_id: record.id,
      loon_name: record.name,
      matched_by: decision.method,
      read_only: readOnly,
      status: record.status ?? null,
      fit: fits.get(item.type)?.get(record.id) ?? null,
      complete: missing.length === 0,
      missing,
      attempts: summarizeAttempts(record, attempts.get(item.type)?.get(record.id) ?? [])
    };
  });
  env.output({ group_id: groupId, style, counts, decisions: out });
}
async function cmdApply(env, values) {
  if (!values.file) env.fail("search apply needs --file <plan.json|->");
  const raw = await env.readJson(values.file);
  if (values.style && raw && typeof raw === "object" && !Array.isArray(raw) && raw.style === void 0) raw.style = values.style;
  const plan = parsePlan(Array.isArray(raw) && values.style ? { style: values.style, records: raw } : raw);
  const client = env.client();
  const groupId = await env.groupId();
  const run = runId(env, values.run) ?? (Number.isInteger(plan.run_id) ? plan.run_id : void 0);
  const recap = await applyPlan(client, plan, { groupId, style: values.style ?? plan.style ?? null, runId: run ?? null, now: env.now });
  env.output(recap);
  if (recap.interrupted) env.fail(`Interrupted: ${recap.interrupted} \u2014 nothing after this point was written; re-run the same plan once Loon answers (what was created is matched, not duplicated).`);
}

// src/cli.ts
var TOKEN_PREFIX2 = "loon_pat_";
var INVALID_TOKEN_MESSAGE = "Token invalid or revoked \u2014 run `loon login`";
var CliError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "CliError";
  }
};
var GLOBAL_OPTIONS = {
  env: { type: "string" },
  group: { type: "string" },
  help: { type: "boolean", short: "h" }
};
var DATA_OPTIONS = {
  data: { type: "string" },
  file: { type: "string" }
};
var YES_OPTION = { yes: { type: "boolean", short: "y" } };
var HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
var GLOBAL_HELP = `loon \u2014 Loon from the command line (Booking & Release)

Usage: loon [--env prod|local] [--group <id>] <command> [options]

Session
  login --web                                    Sign in through the browser (Autoriser in Loon)
  login [--email <e>] [--token <loon_pat_\u2026>]   Sign in with a password, or paste a token
  logout                                         Forget (and revoke) this env's token
  whoami                                         The signed-in user
  groups list | groups use <id>                  Your groups / the default group

Resources (list | get <id> | create | update <id> | delete <id> --yes)
${RESOURCES.map((r) => `  ${r.name.padEnd(20)} ${r.description}`).join("\n")}

Actions
  requests transition <id> --to <status> [--close-siblings]
  campaigns send <id> --yes | test-send <id> --yes | schedule <id> --at <ISO time> --yes
  campaigns preview <id> [--index <n>] [--open]
  templates preview <id|name> [--contact|--festival|--venue|--organization <id>] [--open]
  templates preview <id|name> --edit    Edit it in the browser, Valider saves it
  signatures preview <id|name> [--open | --edit] | signatures default [<id|name>|none]

Mail (booking)
  mail compose --contact|--festival|--venue|--organization <id> --template <id|name> [--open | --edit]
  mail send \u2026 --yes                     Composes the same mail, then sends it
  mail send \u2026 --edit                    Edit it in the browser; its Envoyer button sends it

--edit serves the page on 127.0.0.1 and waits (up to 30 min) for Valider,
Annuler or Ouvrir dans Loon in the browser.

Search (venues, festivals, organizations, contacts \u2014 see \`loon search --help\`)
  search geocode <zone>                 The zone as Nominatim places it
  search discover <osm|musicbrainz|vnpf> --zone <z> --style <genre> [--type venue|festival]
  search crawl <url>... [--style <genre>]   Emails, phone, address, socials of sites
  search match --file <f>               new | match | arbitrate against the group's records
  search apply --file <plan.json>       Writes a plan into Loon, prints the recap

Raw API
  api <METHOD> <path> [--data <json> | --file <f>] [--param k=v]...
      path is relative to /api/v1; {group} expands to the current group

Global options
  --env <prod|local>   Environment (default prod, or $LOON_ENV)
  --group <id>         Group for this command (default: \`loon groups use\`)
  -h, --help           Help (also per command: loon contacts --help)

Output is JSON on stdout; errors go to stderr with exit code 1.
`;
function resourceHelp(resource) {
  const parent = resource.parent ? ` --${resource.parent.flag} <id>` : "";
  const lines = [`loon ${resource.name} \u2014 ${resource.description}`, "", "Usage:"];
  const has = (a) => resource.actions.includes(a);
  if (has("list")) {
    const filters = resource.filters.map((f) => ` [--${f} <v>]`).join("");
    lines.push(`  loon ${resource.name} list${parent}${filters} [--param k=v]...`);
  }
  if (has("get")) lines.push(`  loon ${resource.name} get <id>${parent}`);
  if (has("create")) lines.push(`  loon ${resource.name} create${parent} --data '<json>' | --file <f.json|->`);
  if (has("update")) lines.push(`  loon ${resource.name} update <id>${parent} --data '<json>' | --file <f.json|->`);
  if (has("delete")) lines.push(`  loon ${resource.name} delete <id>${parent} --yes`);
  if (resource.name === "requests") lines.push("  loon requests transition <id> --to <status> [--close-siblings]");
  if (resource.name === "templates") {
    lines.push("  loon templates create --name <n> [--subject <s>] [--html-file <f.html>] [--purpose <p>] [--target <t>] [--language <l>]");
    lines.push("  loon templates update <id> [--name <n>] [--subject <s>] [--html-file <f.html>] [--purpose <p>] [--target <t>] [--language <l>]");
    lines.push("      (or --data / --file as for any resource; the plain body is derived server-side)");
    lines.push("  loon templates preview <id|name> [--contact|--festival [--edition <id>]|--venue|--organization <id>]");
    lines.push("                        [--signature <id|name|none>] [--var k=v]... [--open]");
    lines.push("  loon templates preview <id|name> [--signature <id|name|none>] --edit");
    lines.push("      (edit the subject and body in the browser; Valider saves them to the template)");
    lines.push("", `  purpose: ${TEMPLATE_PURPOSES.join(", ")}`);
    lines.push(`  target:  ${TEMPLATE_TARGETS.join(", ")}`);
    lines.push("  language: a code such as fr, en (empty string clears a field)");
  }
  if (resource.name === "signatures") {
    lines.push("  loon signatures preview <id|name> [--open]");
    lines.push("  loon signatures preview <id|name> --edit   (edit it in the browser; Valider saves it)");
    lines.push("  loon signatures default                 (your default signature in this group)");
    lines.push("  loon signatures default <id|name|none>  (sets / clears it)");
  }
  if (resource.name === "style-fits") {
    lines.push(`  loon style-fits put --data '{"fits":[{"fittable_type":"venue","fittable_id":12,"style":"punk","fit":"core","reason":"\u2026"}]}'`);
    lines.push("      (batch upsert, one fit per record and style; fit: core occasional marginal out closed unknown)");
    lines.push("  list: --param fittable_ids[]=12 (repeatable) to read given records");
  }
  if (resource.name === "research-attempts") {
    lines.push(`  loon research-attempts create --data '{"attempts":[{"researchable_type":"venue","researchable_id":12,"source":"site_officiel","outcome":"not_found"}]}'`);
    lines.push("      (batch; outcome: found not_found blocked)");
    lines.push("  list: --param researchable_ids[]=12 (repeatable, with --researchable_type); --param limit=1000 (default 500)");
  }
  if (resource.name === "search-runs") {
    lines.push("  update: only sources / stats (merged into the stored ones) and finished_at");
  }
  if (resource.name === "campaigns") {
    lines.push("  loon campaigns preview <id> [--index <n>] [--open]   (the email of recipient n, default 0)");
    lines.push("  loon campaigns send <id> --yes");
    lines.push("  loon campaigns test-send <id> --yes      (sends a test to your own address)");
    lines.push("  loon campaigns schedule <id> --at <ISO time> --yes");
  }
  lines.push("", `API: ${resource.path}`);
  return `${lines.join("\n")}
`;
}
var COMMAND_HELP = {
  search: SEARCH_HELP,
  mail: `loon mail compose <target> --template <id|name> [options]
loon mail send    <target> --template <id|name> [options] --yes

Builds a booking email exactly as the web composer prefills it: the template's
{{variables}} filled for the target, your default signature appended, sent
from the group's default mailbox. \`compose\` prints it (JSON: from, to,
subject, body_html, body_text, unresolved); \`send\` refuses while a {{variable}}
is unresolved, prints the mail and exits 1 without --yes.

Target (exactly one)
  --contact <id> | --festival <id> [--edition <id>] | --venue <id> | --organization <id>

Options
  --template <id|name>       Template (exact name, case-insensitive)
  --mailbox <id|email>       Sender mailbox / alias (default: the group's default)
  --signature <id|name|none> Signature (default: your preference, see \`loon signatures default\`)
  --to <address>             Recipient address (default: the target's email)
  --subject <s>              Replaces the template's subject (variables allowed)
  --html-file <f.html>       Replaces the template's HTML body (variables allowed)
  --var k=v                  Sets / overrides a variable (repeatable)
  --request <id>             Links the message to a booking request
  --open                     Writes an HTML preview and opens it in the browser
  --edit                     Opens the mail in an editable page served on 127.0.0.1 and
                             waits (up to 30 min): compose prints your version after
                             Valider; send sends it when you click Envoyer (no --yes
                             needed); Annuler exits 1 with nothing sent; Ouvrir dans Loon
                             (contact targets) hands it over as a draft of the web composer
  --yes                      (send) Really send
`,
  login: `loon login --web
loon login [--email <email>] [--token <loon_pat_\u2026>]

--web opens Loon in the browser (R\xE9glages \u203A Acc\xE8s API \u203A Autoriser): once you
click Autoriser there, a token "loon-cli <hostname>" is created with your web
session and handed back to the CLI on 127.0.0.1. Refuser, or no answer within
10 minutes, exits 1 with nothing saved. The command waits for the browser: from
an agent, run it in the background.

--token - reads the token from stdin (keeps it out of the command line).

Without --token or --web, asks for your email and password and creates a token named
"loon-cli <hostname>". Leave the email empty to paste a token instead (Google /
Apple accounts: create one in Settings \u203A API access). Tokens are stored per env
in ~/.config/loon/config.json (mode 600).
`,
  logout: "loon logout\n\nRevokes the token the CLI created (if any) and forgets this env.\n",
  whoami: "loon whoami\n\nPrints the signed-in user, the env and the default group.\n",
  groups: "loon groups list\nloon groups use <id>\n\nLists your groups / sets the default group of this env.\n",
  api: `loon api <METHOD> <path> [--data '<json>' | --file <f.json|->] [--param k=v]...

Calls any endpoint. <path> is relative to /api/v1 (a leading /v1 is accepted);
{group} expands to the current group. Example:
  loon api POST '/groups/{group}/booking_requests/42/transition' --data '{"status":"confirmed"}'
`
};
var Context = class {
  deps;
  envName;
  baseUrl;
  groupFlag;
  envConfig;
  constructor(deps, envName, groupFlag) {
    this.deps = deps;
    this.envName = envName;
    this.baseUrl = baseUrlFor(envName);
    this.groupFlag = groupFlag;
    this.envConfig = getEnvConfig(readConfig(deps.configPath), envName);
  }
  anonymousClient() {
    return new LoonClient({ baseUrl: this.baseUrl, fetch: this.deps.fetch });
  }
  client() {
    const token = this.envConfig.token;
    if (!token) {
      const envHint = this.envName === "prod" ? "" : ` --env ${this.envName}`;
      throw new CliError(`Not logged in (env ${this.envName}) \u2014 run \`loon${envHint} login\``);
    }
    return new LoonClient({ baseUrl: this.baseUrl, token, fetch: this.deps.fetch });
  }
  save(patch) {
    const config = updateEnvConfig(this.deps.configPath, this.envName, patch);
    this.envConfig = getEnvConfig(config, this.envName);
  }
  /** The group known without a request (flag, then config). */
  knownGroupId() {
    if (this.groupFlag !== void 0) return parseId(this.groupFlag, "--group");
    return this.envConfig.groupId;
  }
  /** Flag, then config, then the only group; otherwise an error listing them. */
  async groupId() {
    const known = this.knownGroupId();
    if (known !== void 0) return known;
    const groups = await listGroups(this.client());
    if (groups.length === 1) return groups[0].id;
    if (groups.length === 0) throw new CliError("You belong to no group.");
    const list = groups.map((g) => `  ${String(g.id).padStart(6)}  ${g.name}`).join("\n");
    throw new CliError(`Several groups \u2014 choose one with \`loon groups use <id>\` (or --group <id>):
${list}`);
  }
};
async function listGroups(client) {
  const body = await client.get("/v1/groups");
  return body?.groups ?? [];
}
function parseId(value, label = "id") {
  if (value === void 0 || !/^\d+$/.test(value)) {
    throw new CliError(`Expected a numeric ${label}${value === void 0 ? "" : `, got "${value}"`}`);
  }
  return Number(value);
}
function parseCommand(argv, options) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: { ...GLOBAL_OPTIONS, ...options },
      strict: true,
      allowPositionals: true
    });
    return { values, positionals };
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
}
function parseParams(params) {
  const out = {};
  for (const entry of params ?? []) {
    const index = entry.indexOf("=");
    if (index <= 0) throw new CliError(`--param expects key=value, got "${entry}"`);
    out[entry.slice(0, index)] = entry.slice(index + 1);
  }
  return out;
}
async function readData(values, deps, required) {
  const data = values.data;
  const file = values.file;
  if (data !== void 0 && file !== void 0) throw new CliError("Use either --data or --file, not both");
  let raw;
  let source = "--data";
  if (data !== void 0) raw = data;
  if (file !== void 0) {
    source = file === "-" ? "stdin" : file;
    try {
      raw = file === "-" ? await deps.readStdin() : deps.readFile(file);
    } catch (error) {
      throw new CliError(`Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (raw === void 0) {
    if (required) throw new CliError("Missing payload: --data '<json>' or --file <f.json|->");
    return void 0;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new CliError(`Invalid JSON in ${source}`);
  }
}
function output(deps, value) {
  deps.stdout(`${JSON.stringify(value ?? null, null, 2)}
`);
}
function confirmGuard(values, description) {
  if (values.yes === true) return;
  throw new CliError(`${description}
Re-run with --yes to confirm.`);
}
function displayPath(ctx, template, values) {
  const known = ctx.knownGroupId();
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    if (key === "group") return known !== void 0 ? String(known) : match;
    const value = values[key];
    return value === void 0 ? match : String(value);
  });
}
async function cmdLogin(ctx, argv) {
  const { values } = parseCommand(argv, { token: { type: "string" }, email: { type: "string" }, web: { type: "boolean" } });
  const { deps } = ctx;
  let token = values.token?.trim();
  let tokenId;
  if (values.web === true && (values.token !== void 0 || values.email !== void 0)) {
    throw new CliError("Use --web alone (not with --token or --email)");
  }
  const fromStdin = token === "-";
  if (fromStdin) token = (await deps.readStdin()).trim();
  if (values.web === true) {
    ;
    ({ token, tokenId } = await webLogin(ctx));
  } else if (!token && !fromStdin) {
    const email = (values.email ?? await deps.prompt("Email (leave empty to paste an API token): ")).trim();
    if (!email) {
      token = (await deps.prompt("API token: ", { hidden: true })).trim();
    } else {
      const password = await deps.prompt("Password: ", { hidden: true });
      const anon = ctx.anonymousClient();
      const session = await anon.request("POST", "/v1/auth/login", {
        body: { email, password }
      });
      try {
        const created = await anon.request("POST", "/v1/api_tokens", {
          body: { name: `loon-cli ${deps.hostname()}` },
          token: session.access_token
        });
        token = created.api_token.token;
        tokenId = created.api_token.id;
      } finally {
        try {
          await anon.request("DELETE", "/v1/auth/logout", {
            body: { refresh_token: session.refresh_token },
            token: session.access_token
          });
        } catch {
        }
      }
    }
  }
  if (!token || !token.startsWith(TOKEN_PREFIX2)) {
    throw new CliError(`Not a Loon API token (expected ${TOKEN_PREFIX2}\u2026)`);
  }
  const client = new LoonClient({ baseUrl: ctx.baseUrl, token, fetch: deps.fetch });
  let me;
  let groups;
  try {
    me = await client.get("/v1/auth/me");
    groups = await listGroups(client);
  } catch (error) {
    if (tokenId !== void 0) {
      try {
        await client.delete(`/v1/api_tokens/${tokenId}`);
      } catch {
      }
    }
    throw error;
  }
  const previous = ctx.envConfig;
  ctx.save(null);
  ctx.save({ token, tokenId, groupId: groups.length === 1 ? groups[0].id : void 0 });
  if (previous.tokenId && previous.token && previous.token !== token) {
    try {
      await new LoonClient({ baseUrl: ctx.baseUrl, token: previous.token, fetch: deps.fetch }).delete(`/v1/api_tokens/${previous.tokenId}`);
    } catch {
    }
  }
  output(deps, {
    env: ctx.envName,
    base_url: ctx.baseUrl,
    user: me.user,
    group_id: ctx.envConfig.groupId ?? null,
    groups: groups.map((g) => ({ id: g.id, name: g.name }))
  });
  if (groups.length > 1) deps.stderr("Several groups: choose the default one with `loon groups use <id>`.\n");
}
function authorizeUrl(envName, callbackUrl, state, name, expires) {
  const params = new URLSearchParams({ callback: callbackUrl, state, name, expires: String(expires) });
  return `${WEB_ORIGINS[envName]}/settings/api/authorize?${params.toString()}`;
}
async function webLogin(ctx) {
  const { deps } = ctx;
  const state = deps.newState();
  let callback;
  try {
    callback = await deps.startLogin({ state });
  } catch (error) {
    throw new CliError(`Cannot start the sign-in callback: ${error instanceof Error ? error.message : String(error)}`);
  }
  const url = authorizeUrl(ctx.envName, callback.callbackUrl, state, `loon-cli ${deps.hostname()}`, callback.deadline);
  deps.stderr(`Sign in to Loon in your browser:
${url}
waiting for Autoriser\u2026 (${Math.round(LOGIN_TIMEOUT_MS / 6e4)} min max, Ctrl+C to cancel)
`);
  try {
    await deps.opener(url);
  } catch (error) {
    deps.stderr(`Warning: could not open the browser (${error instanceof Error ? error.message : String(error)}) \u2014 open the URL above yourself.
`);
  }
  const outcome = await callback.result;
  if (outcome.action === "denied") throw new CliError("Sign-in refused in the browser \u2014 nothing was saved.");
  if (outcome.action === "timeout") throw new CliError("No answer from the browser \u2014 nothing was saved. Run `loon login --web` again.");
  return { token: outcome.token, tokenId: outcome.tokenId };
}
async function cmdLogout(ctx, argv) {
  parseCommand(argv, {});
  const { token, tokenId } = ctx.envConfig;
  let revoked = false;
  if (token && tokenId) {
    try {
      await ctx.client().delete(`/v1/api_tokens/${tokenId}`);
      revoked = true;
    } catch {
    }
  }
  ctx.save(null);
  output(ctx.deps, { env: ctx.envName, logged_out: true, revoked });
}
async function cmdWhoami(ctx, argv) {
  parseCommand(argv, {});
  const me = await ctx.client().get("/v1/auth/me");
  output(ctx.deps, { env: ctx.envName, base_url: ctx.baseUrl, group_id: ctx.knownGroupId() ?? null, user: me.user });
}
async function cmdGroups(ctx, argv) {
  const { positionals } = parseCommand(argv, {});
  const sub = positionals[1] ?? "list";
  const client = ctx.client();
  if (sub === "list") {
    const body = await client.get("/v1/groups");
    output(ctx.deps, unwrap(body, "groups"));
    return;
  }
  if (sub === "use") {
    const id = parseId(positionals[2], "group id");
    const group = (await listGroups(client)).find((g) => g.id === id);
    if (!group) throw new CliError(`Group ${id} not found among your groups (see \`loon groups list\`)`);
    ctx.save({ groupId: id });
    output(ctx.deps, { env: ctx.envName, group_id: id, name: group.name });
    return;
  }
  throw new CliError(`Unknown subcommand "groups ${sub}" (expected list | use <id>)`);
}
var TEMPLATE_PURPOSES = ["first_contact", "follow_up", "festival_application", "reply", "press", "other"];
var TEMPLATE_TARGETS = ["contact", "festival", "venue", "organization", "any"];
var TEMPLATE_FIELD_FLAGS = {
  name: "name",
  subject: "subject_template",
  purpose: "purpose",
  target: "target_kind",
  language: "language"
};
var TARGET_OPTIONS = {
  contact: { type: "string" },
  festival: { type: "string" },
  edition: { type: "string" },
  venue: { type: "string" },
  organization: { type: "string" }
};
var OPEN_OPTION = { open: { type: "boolean" } };
var EDIT_OPTION = { edit: { type: "boolean" } };
var EXTRA_ACTIONS = {
  requests: ["transition"],
  campaigns: ["send", "test-send", "schedule", "preview"],
  templates: ["preview"],
  signatures: ["preview", "default"],
  "style-fits": ["put"]
};
function actionOptions(resource, action) {
  const parent = resource.parent ? { [resource.parent.flag]: { type: "string" } } : {};
  if (resource.name === "templates" && (action === "create" || action === "update")) {
    const sugar = { "html-file": { type: "string" } };
    for (const flag of Object.keys(TEMPLATE_FIELD_FLAGS)) sugar[flag] = { type: "string" };
    return { ...DATA_OPTIONS, ...sugar };
  }
  if (action === "preview") {
    if (resource.name === "templates") {
      return { ...TARGET_OPTIONS, ...OPEN_OPTION, ...EDIT_OPTION, signature: { type: "string" }, var: { type: "string", multiple: true } };
    }
    if (resource.name === "campaigns") return { ...OPEN_OPTION, index: { type: "string" } };
    return { ...OPEN_OPTION, ...EDIT_OPTION };
  }
  switch (action) {
    case "list": {
      const filters = {};
      for (const f of resource.filters) filters[f] = { type: "string" };
      return { ...parent, ...filters, param: { type: "string", multiple: true } };
    }
    case "get":
      return parent;
    case "create":
    case "update":
      return { ...parent, ...DATA_OPTIONS };
    case "delete":
      return { ...parent, ...YES_OPTION };
    case "transition":
      return { to: { type: "string" }, "close-siblings": { type: "boolean" } };
    case "send":
    case "test-send":
      return YES_OPTION;
    case "put":
      return DATA_OPTIONS;
    case "schedule":
      return { ...YES_OPTION, at: { type: "string" } };
    default:
      return {};
  }
}
async function cmdResource(ctx, resource, argv) {
  const pre = parseArgs({ args: argv, options: GLOBAL_OPTIONS, strict: false, allowPositionals: true });
  const action = pre.positionals[1];
  if (!action) {
    ctx.deps.stdout(resourceHelp(resource));
    return;
  }
  const extras = EXTRA_ACTIONS[resource.name] ?? [];
  const extra = extras.includes(action);
  if (!extra && !resource.actions.includes(action)) {
    const expected = [...resource.actions, ...extras].join(", ");
    throw new CliError(`Unknown action "${resource.name} ${action}" (expected: ${expected})
See \`loon ${resource.name} --help\`.`);
  }
  const { values, positionals } = parseCommand(argv, actionOptions(resource, action));
  if (resource.name === "templates" && action === "preview") return previewTemplate(ctx, values, positionals);
  if (resource.name === "signatures" && action === "preview") return previewSignature(ctx, values, positionals);
  if (resource.name === "signatures" && action === "default") return signatureDefault(ctx, positionals);
  const placeholders = {};
  if (resource.parent) {
    const raw = values[resource.parent.flag];
    if (raw === void 0) throw new CliError(`${resource.name} needs --${resource.parent.flag} <id>`);
    placeholders[resource.parent.flag] = parseId(raw, `--${resource.parent.flag}`);
  }
  const takesId = action !== "list" && action !== "create" && action !== "put";
  const id = takesId ? parseId(positionals[2]) : void 0;
  if (positionals.length > (takesId ? 3 : 2)) {
    throw new CliError(`Unexpected argument "${positionals[takesId ? 3 : 2]}"`);
  }
  const collection = () => expandPath(resource.path, placeholders);
  const member = () => `${collection()}/${id}`;
  const shown = (suffix = "") => `${displayPath(ctx, resource.path, placeholders)}${suffix}`;
  if (action === "delete") {
    confirmGuard(values, `Would DELETE ${shown(`/${id}`)} (env ${ctx.envName}): deletes ${resource.name} ${id}.`);
  } else if (action === "send") {
    confirmGuard(values, `Would POST ${shown(`/${id}/send`)} (env ${ctx.envName}): sends campaign ${id} to its recipients.`);
  } else if (action === "test-send") {
    confirmGuard(values, `Would POST ${shown("/test_send")} (env ${ctx.envName}): emails a test of campaign ${id} to your own address.`);
  } else if (action === "schedule") {
    if (!values.at) throw new CliError("campaigns schedule needs --at <ISO time>");
    confirmGuard(values, `Would POST ${shown(`/${id}/schedule`)} (env ${ctx.envName}): schedules campaign ${id} for ${String(values.at)}.`);
  } else if (action === "transition" && !values.to) {
    throw new CliError("requests transition needs --to <status>");
  }
  const client = ctx.client();
  if (needsGroup(resource)) placeholders.group = await ctx.groupId();
  switch (action) {
    case "list": {
      const query = { ...parseParams(values.param) };
      for (const f of resource.filters) {
        if (values[f] !== void 0) query[resource.filterParams?.[f] ?? f] = values[f];
      }
      output(ctx.deps, unwrap(await client.get(collection(), query), resource.listKey));
      return;
    }
    case "get":
      output(ctx.deps, unwrap(await client.get(member()), resource.itemKey));
      return;
    case "create":
    case "update": {
      const payload = resource.name === "templates" ? templatePayload(values, ctx.deps, action === "create") : await readData(values, ctx.deps, true);
      const body = await payload;
      const result = action === "create" ? await client.post(collection(), body) : await client.patch(member(), body);
      output(ctx.deps, unwrap(result, resource.itemKey));
      return;
    }
    case "delete":
      output(ctx.deps, await client.delete(member()));
      return;
    case "transition": {
      const body = { status: values.to };
      if (values["close-siblings"] !== void 0) body.close_siblings = values["close-siblings"];
      output(ctx.deps, await client.post(`${member()}/transition`, body));
      return;
    }
    case "send":
      output(ctx.deps, await client.post(`${member()}/send`));
      return;
    case "test-send":
      output(ctx.deps, await client.post(`${collection()}/test_send`, { campaign_id: id }));
      return;
    case "put":
      output(ctx.deps, unwrap(await client.request("PUT", collection(), { body: await readData(values, ctx.deps, true) }), resource.listKey));
      return;
    case "schedule":
      output(ctx.deps, await client.post(`${member()}/schedule`, { scheduled_at: values.at }));
      return;
    case "preview": {
      const body = { campaign_id: id };
      if (values.index !== void 0) body.index = parseId(values.index, "--index");
      const preview = await client.post(`${collection()}/preview`, body);
      const recipient = preview.recipient;
      const to = recipient?.email ? recipient.name ? `${recipient.name} <${recipient.email}>` : recipient.email : null;
      await emitPreview(ctx, `Campaign ${id}`, { subject: preview.subject ?? "", to, html: preview.body_html ?? "" }, { kind: "campaign", id }, values.open === true, {
        subject: preview.subject ?? "",
        to
      }, loonLink(ctx, "campaign", id));
      return;
    }
  }
}
async function templatePayload(values, deps, creating) {
  const sugarUsed = values["html-file"] !== void 0 || Object.keys(TEMPLATE_FIELD_FLAGS).some((flag) => values[flag] !== void 0);
  const base = await readData(values, deps, !sugarUsed);
  if (base !== void 0 && (base === null || typeof base !== "object" || Array.isArray(base))) {
    throw new CliError("The template payload must be a JSON object");
  }
  const payload = { ...base };
  for (const [flag, field] of Object.entries(TEMPLATE_FIELD_FLAGS)) {
    const value = values[flag];
    if (value === void 0) continue;
    payload[field] = value === "" && ["purpose", "target_kind", "language"].includes(field) ? null : value;
  }
  const htmlFile = values["html-file"];
  if (htmlFile !== void 0) {
    try {
      payload.body_template_html = htmlFile === "-" ? await deps.readStdin() : deps.readFile(htmlFile);
    } catch (error) {
      throw new CliError(`Cannot read ${htmlFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (creating && !payload.name) throw new CliError('templates create needs --name <name> (or a "name" in --data)');
  return payload;
}
function groupPath(groupId, suffix) {
  return `/v1/groups/${groupId}${suffix}`;
}
function pickByIdOrName(items, ref, label, listCommand) {
  const wanted = ref.trim().toLowerCase();
  const found = (/^\d+$/.test(ref.trim()) ? items.find((item) => item.id === Number(ref.trim())) : void 0) ?? items.find((item) => (item.name ?? "").trim().toLowerCase() === wanted);
  if (found) return found;
  const list = items.map((item) => `  ${String(item.id).padStart(6)}  ${item.name ?? ""}`).join("\n");
  throw new CliError(`No ${label} "${ref}"${items.length ? ` \u2014 the group's ${label}s:
${list}` : ` (the group has none; see \`${listCommand}\`)`}`);
}
async function fetchTemplate(client, groupId, ref) {
  const body = await client.get(groupPath(groupId, "/email_templates"));
  const templates = unwrap(body, "email_templates") ?? [];
  return pickByIdOrName(templates, ref, "template", "loon templates list");
}
async function fetchSignatures(client, groupId) {
  return unwrap(await client.get(groupPath(groupId, "/signatures")), "signatures") ?? [];
}
async function resolveSignature(client, groupId, ref) {
  if (ref !== void 0 && ref.trim().toLowerCase() === "none") return null;
  const signatures = await fetchSignatures(client, groupId);
  if (ref !== void 0) return pickByIdOrName(signatures, ref, "signature", "loon signatures list");
  const preference = await client.get(groupPath(groupId, "/signature_preference"));
  const id = preference?.signature_id;
  return id == null ? null : signatures.find((s) => s.id === id) ?? null;
}
var isEmailMailbox = (mailbox) => !mailbox.channel_type || mailbox.channel_type === "email";
async function resolveMailbox(client, groupId, ref) {
  const mailboxes = unwrap(await client.get(groupPath(groupId, "/mailboxes")), "mailboxes") ?? [];
  const describe = () => mailboxes.length === 0 ? " (the group has no mailbox \u2014 connect one in the web app)" : `
The group's mailboxes:
${mailboxes.map((m) => `  ${String(m.id).padStart(6)}  ${m.email_address ?? "?"}  ${m.channel_type ?? "email"}${m.is_default ? "  (default)" : ""}${m.status && m.status !== "connected" ? `  [${m.status}]` : ""}`).join("\n")}`;
  let mailbox;
  if (ref === void 0) {
    mailbox = mailboxes.find((m) => m.is_default && isEmailMailbox(m));
    if (!mailbox) throw new CliError(`No default email mailbox \u2014 choose one with --mailbox <id|email>${describe()}`);
  } else {
    const wanted = ref.trim().toLowerCase();
    mailbox = /^\d+$/.test(wanted) ? mailboxes.find((m) => m.id === Number(wanted)) : mailboxes.find((m) => (m.email_address ?? "").toLowerCase() === wanted);
    if (!mailbox) throw new CliError(`No mailbox matches "${ref}"${describe()}`);
  }
  if (!isEmailMailbox(mailbox)) throw new CliError(`Mailbox ${mailbox.id} is a ${mailbox.channel_type} channel, not an email mailbox${describe()}`);
  if (mailbox.status !== "connected") {
    throw new CliError(`Mailbox ${mailbox.id} (${mailbox.email_address ?? "?"}) is ${mailbox.status ?? "not connected"} \u2014 it cannot send${describe()}`);
  }
  return mailbox;
}
async function resolveTarget(client, groupId, values, optional) {
  const given = ["contact", "festival", "venue", "organization"].filter((flag) => values[flag] !== void 0);
  if (given.length > 1) throw new CliError(`Give one target only (got --${given.join(", --")})`);
  if (values.edition !== void 0 && given[0] !== "festival") throw new CliError("--edition goes with --festival <id>");
  if (given.length === 0) {
    if (optional) return null;
    throw new CliError("Missing target: --contact <id> | --festival <id> [--edition <id>] | --venue <id> | --organization <id>");
  }
  const kind = given[0];
  const id = parseId(values[kind], `--${kind}`);
  switch (kind) {
    case "contact":
      return { kind, contact: unwrap(await client.get(groupPath(groupId, `/booking_contacts/${id}`)), "contact") };
    case "festival": {
      const festival = unwrap(await client.get(groupPath(groupId, `/booking_festivals/${id}`)), "festival");
      if (values.edition === void 0) return { kind, festival };
      const editionId = parseId(values.edition, "--edition");
      const edition = unwrap(await client.get(groupPath(groupId, `/booking_festivals/${id}/editions/${editionId}`)), "edition");
      return { kind, festival, edition };
    }
    case "venue":
      return { kind, venue: unwrap(await client.get(groupPath(groupId, `/booking_venues/${id}`)), "venue") };
    case "organization":
      return { kind, organization: unwrap(await client.get(groupPath(groupId, `/booking_organizations/${id}`)), "organization") };
  }
}
async function groupContext(ctx, client, groupId) {
  const group = (await listGroups(client)).find((g) => g.id === groupId);
  let epkUrl = "";
  try {
    const kit = unwrap(await client.get(groupPath(groupId, "/booking_press_kit")), "press_kit");
    if (kit?.published && kit.public_slug) epkUrl = `${WEB_ORIGINS[ctx.envName]}/epk/${kit.public_slug}`;
  } catch (error) {
    if (!(error instanceof LoonApiError) || error.kind !== "not_found" && error.kind !== "forbidden") throw error;
  }
  return { name: group?.name ?? "", epkUrl };
}
function parseVars(entries) {
  const out = {};
  for (const entry of entries ?? []) {
    const index = entry.indexOf("=");
    const key = index > 0 ? entry.slice(0, index).trim() : "";
    if (!/^\w+$/.test(key)) throw new CliError(`--var expects name=value, got "${entry}"`);
    out[key] = entry.slice(index + 1);
  }
  return out;
}
async function emitPreview(ctx, title, content, target, open, extra = {}, loonHref) {
  const path = writePreviewFile(ctx, title, content, target, loonHref);
  const opened = open ? await openPreview(ctx, path) : false;
  output(ctx.deps, { ...extra, preview: path, opened });
}
function writePreviewFile(ctx, title, content, target, loonHref) {
  try {
    return writePreview(title, content, target, { tmpDir: ctx.deps.tmpDir }, loonHref);
  } catch (error) {
    throw new CliError(`Cannot write the preview: ${error instanceof Error ? error.message : String(error)}`);
  }
}
async function openPreview(ctx, path) {
  try {
    await ctx.deps.opener(path);
    return true;
  } catch (error) {
    ctx.deps.stderr(`Warning: could not open the preview (${error instanceof Error ? error.message : String(error)}) \u2014 open ${path} yourself.
`);
    return false;
  }
}
function loonLink(ctx, kind, id) {
  const web = WEB_ORIGINS[ctx.envName];
  switch (kind) {
    case "template":
      return `${web}/booking/templates?template=${id}`;
    case "signature":
      return `${web}/booking/mailbox?tab=signatures`;
    case "campaign":
      return `${web}/release/campaigns/${id}`;
    case "draft":
      return `${web}/booking/messages?draft=${id}`;
  }
}
function refuseEditWithOpen(values) {
  if (values.edit === true && values.open === true) throw new CliError("Use either --open (a static preview) or --edit (an editable one), not both");
}
function blankFields(subject, html) {
  const noSubject = subject !== null && subject.trim() === "";
  const noBody = htmlIsBlank(html);
  if (noSubject && noBody) return "Le sujet et le texte sont vides";
  if (noSubject) return "Le sujet est vide";
  if (noBody) return "Le texte est vide";
  return null;
}
async function runEdit(ctx, run) {
  const { deps } = ctx;
  const guarded = (handler) => async (submission) => {
    let answer;
    try {
      answer = await handler(submission);
    } catch (error) {
      answer = { error: formatError(error, void 0) };
    }
    if ("error" in answer) deps.stderr(`${answer.error}
(the page stays open)
`);
    return answer;
  };
  let session;
  try {
    session = await deps.startEdit({
      page: (nonce) => editablePage(run.title, run.content, { nonce, submitLabel: run.submitLabel, doneMessage: run.doneMessage, openInLoon: run.openInLoon, lockSignature: run.lockSignature }),
      onSubmit: guarded(run.onSubmit),
      onOpenInLoon: run.onOpenInLoon ? guarded(run.onOpenInLoon) : void 0
    });
  } catch (error) {
    throw new CliError(`Cannot start the editable preview: ${error instanceof Error ? error.message : String(error)}`);
  }
  deps.stderr(`Preview: ${session.url}
waiting for you in the browser\u2026 (Ctrl+C to cancel)
`);
  try {
    await deps.opener(session.url);
  } catch (error) {
    deps.stderr(`Warning: could not open the browser (${error instanceof Error ? error.message : String(error)}) \u2014 open the URL above yourself.
`);
  }
  const outcome = await session.result;
  if (outcome.action === "cancel") {
    output(deps, { cancelled: true });
    throw new CliError("Cancelled in the preview \u2014 nothing was written or sent.");
  }
  if (outcome.action === "timeout") throw new CliError("No answer from the preview \u2014 nothing was written or sent.");
  return outcome;
}
function singleRef(positionals, usage) {
  const ref = positionals[2];
  if (ref === void 0 || ref.trim() === "") throw new CliError(`Usage: ${usage}`);
  if (positionals.length > 3) throw new CliError(`Unexpected argument "${positionals[3]}"`);
  return ref;
}
async function previewTemplate(ctx, values, positionals) {
  const ref = singleRef(positionals, "loon templates preview <id|name> [--contact <id> \u2026] [--open | --edit]");
  const edit = values.edit === true;
  refuseEditWithOpen(values);
  if (edit && ["contact", "festival", "edition", "venue", "organization"].some((flag) => values[flag] !== void 0)) {
    throw new CliError("templates preview --edit edits the template as written: with a target its variables are filled \u2014 use `mail compose --edit` to edit that mail");
  }
  const client = ctx.client();
  const groupId = await ctx.groupId();
  const template = await fetchTemplate(client, groupId, ref);
  const target = await resolveTarget(client, groupId, values, true);
  const open = values.open === true;
  const previewTarget = { kind: "template", id: template.id };
  const title = `Template ${template.id} \u2014 ${template.name}`;
  if (!target) {
    const signature2 = values.signature !== void 0 ? await resolveSignature(client, groupId, values.signature) : null;
    const html = template.body_template_html?.trim() ? template.body_template_html : plainTextToHtml(template.body_template ?? "");
    const withSignature = signature2 ? appendSignature(html ?? "", signature2, "html") : html ?? "";
    if (edit) return editTemplate(ctx, client, groupId, template, title, withSignature, signature2 !== null && withSignature !== (html ?? ""));
    await emitPreview(ctx, title, { subject: template.subject_template ?? "", html: withSignature }, previewTarget, open, {
      template: { id: template.id, name: template.name }
    }, loonLink(ctx, "template", template.id));
    return;
  }
  const signature = await resolveSignature(client, groupId, values.signature);
  warnTargetMismatch(ctx, template, target);
  const mail = composeMail({
    template,
    target,
    group: await groupContext(ctx, client, groupId),
    signature,
    vars: parseVars(values.var)
  });
  await emitPreview(ctx, title, { subject: mail.subject, to: mail.to, html: mail.body_html }, previewTarget, open, {
    template: mail.template,
    target: mail.target,
    subject: mail.subject,
    unresolved: mail.unresolved
  }, loonLink(ctx, "template", template.id));
}
async function editTemplate(ctx, client, groupId, template, title, html, signatureAppended) {
  const url = loonLink(ctx, "template", template.id);
  const outcome = await runEdit(ctx, {
    title,
    content: { subject: template.subject_template ?? "", html },
    submitLabel: "Valider",
    doneMessage: "Mod\xE8le enregistr\xE9 \u2014 vous pouvez fermer cet onglet.",
    openInLoon: "discard",
    lockSignature: signatureAppended,
    onSubmit: async ({ subject, html: edited }) => {
      const body = signatureAppended ? stripSignatureBlock(edited.trim()) : edited.trim();
      const blank2 = blankFields(subject, body);
      if (blank2) return { error: `${blank2} \u2014 rien n'a \xE9t\xE9 enregistr\xE9.` };
      const saved = await client.patch(groupPath(groupId, `/email_templates/${template.id}`), {
        subject_template: subject ?? "",
        body_template_html: body
      });
      return { value: unwrap(saved, "email_template") };
    },
    onOpenInLoon: async () => ({ value: null, redirect: url })
  });
  output(ctx.deps, outcome.action === "open" ? { handed_off: { url } } : outcome.value);
}
async function previewSignature(ctx, values, positionals) {
  const ref = singleRef(positionals, "loon signatures preview <id|name> [--open | --edit]");
  refuseEditWithOpen(values);
  const client = ctx.client();
  const groupId = await ctx.groupId();
  const signature = pickByIdOrName(await fetchSignatures(client, groupId), ref, "signature", "loon signatures list");
  const html = signature.body_html?.trim() ? signature.body_html : plainTextToHtml(signature.body_text ?? "");
  const title = `Signature ${signature.id} \u2014 ${signature.name ?? ""}`;
  const url = loonLink(ctx, "signature", signature.id);
  if (values.edit === true) {
    const outcome = await runEdit(ctx, {
      title,
      content: { html },
      submitLabel: "Valider",
      doneMessage: "Signature enregistr\xE9e \u2014 vous pouvez fermer cet onglet.",
      openInLoon: "discard",
      onSubmit: async ({ html: edited }) => ({
        value: unwrap(await client.patch(groupPath(groupId, `/signatures/${signature.id}`), { body_html: edited.trim() }), "signature")
      }),
      onOpenInLoon: async () => ({ value: null, redirect: url })
    });
    output(ctx.deps, outcome.action === "open" ? { handed_off: { url } } : outcome.value);
    return;
  }
  await emitPreview(ctx, title, { html }, { kind: "signature", id: signature.id }, values.open === true, {
    signature: { id: signature.id, name: signature.name ?? null }
  }, url);
}
async function signatureDefault(ctx, positionals) {
  if (positionals.length > 3) throw new CliError(`Unexpected argument "${positionals[3]}"`);
  const ref = positionals[2];
  const client = ctx.client();
  const groupId = await ctx.groupId();
  const signatures = await fetchSignatures(client, groupId);
  let signatureId;
  if (ref === void 0) {
    const preference = await client.get(groupPath(groupId, "/signature_preference"));
    signatureId = preference?.signature_id ?? null;
  } else {
    const wanted = ref.trim().toLowerCase() === "none" ? null : pickByIdOrName(signatures, ref, "signature", "loon signatures list").id;
    const saved = await client.patch(groupPath(groupId, "/signature_preference"), { signature_id: wanted });
    signatureId = saved?.signature_id ?? null;
  }
  const signature = signatureId == null ? null : signatures.find((s) => s.id === signatureId) ?? null;
  output(ctx.deps, { signature_id: signatureId, signature: signature ? { id: signature.id, name: signature.name ?? null } : null });
}
var MAIL_OPTIONS = {
  ...TARGET_OPTIONS,
  ...OPEN_OPTION,
  ...EDIT_OPTION,
  ...YES_OPTION,
  template: { type: "string" },
  mailbox: { type: "string" },
  signature: { type: "string" },
  to: { type: "string" },
  subject: { type: "string" },
  "html-file": { type: "string" },
  var: { type: "string", multiple: true },
  request: { type: "string" }
};
var CLIENT_SEND_KEY_MAX_LENGTH = 100;
function clientSendKey(envName, groupId, mail, now = /* @__PURE__ */ new Date()) {
  const day = now.toISOString().slice(0, 10);
  const material = JSON.stringify([envName, groupId, mail.mailbox_id, mail.target.kind, mail.target.id, mail.to, mail.subject, mail.body_html, day]);
  return createHash("sha256").update(material).digest("hex").slice(0, CLIENT_SEND_KEY_MAX_LENGTH);
}
function warnTargetMismatch(ctx, template, target) {
  const kind = template.target_kind;
  if (kind && kind !== "any" && kind !== target.kind) {
    ctx.deps.stderr(`Warning: template "${template.name}" targets ${kind}, not ${target.kind}.
`);
  }
}
function targetParam(mail) {
  const key = { contact: "contact_id", festival: "festival_id", venue: "venue_id", organization: "organization_id" }[mail.target.kind];
  return { [key]: mail.target.id };
}
async function cmdMail(ctx, argv) {
  const { values, positionals } = parseCommand(argv, MAIL_OPTIONS);
  const sub = positionals[1];
  if (sub !== "compose" && sub !== "send") {
    if (sub === void 0) {
      ctx.deps.stdout(COMMAND_HELP.mail);
      return;
    }
    throw new CliError(`Unknown subcommand "mail ${sub}" (expected compose | send)`);
  }
  if (positionals.length > 2) throw new CliError(`Unexpected argument "${positionals[2]}"`);
  if (values.template === void 0) throw new CliError(`mail ${sub} needs --template <id|name>`);
  if (sub === "compose" && values.yes !== void 0) throw new CliError("--yes goes with `mail send`");
  refuseEditWithOpen(values);
  const requestId = values.request !== void 0 ? parseId(values.request, "--request") : void 0;
  let html;
  const htmlFile = values["html-file"];
  if (htmlFile !== void 0) {
    try {
      html = htmlFile === "-" ? await ctx.deps.readStdin() : ctx.deps.readFile(htmlFile);
    } catch (error) {
      throw new CliError(`Cannot read ${htmlFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const vars = parseVars(values.var);
  const client = ctx.client();
  const groupId = await ctx.groupId();
  const target = await resolveTarget(client, groupId, values, false);
  const template = await fetchTemplate(client, groupId, values.template);
  const mailbox = await resolveMailbox(client, groupId, values.mailbox);
  const signature = await resolveSignature(client, groupId, values.signature);
  const group = await groupContext(ctx, client, groupId);
  warnTargetMismatch(ctx, template, target);
  const mail = composeMail({
    template,
    target,
    group,
    signature,
    mailbox,
    vars,
    overrides: {
      subject: values.subject,
      html,
      to: values.to?.trim() || void 0
    }
  });
  if (!mail.to) {
    const who = `${mail.target.kind} ${mail.target.id}${mail.target.name ? ` (${mail.target.name})` : ""}`;
    throw new CliError(`The ${who} has no email address \u2014 pass --to <address>`);
  }
  if (values.edit === true) return editMail(ctx, client, groupId, sub, mail, template, requestId);
  let preview;
  if (values.open === true) {
    const path = writePreviewFile(ctx, `Mail \u2014 ${template.name}`, { subject: mail.subject, from: mail.from, to: mail.to, html: mail.body_html }, { kind: "mail", id: template.id });
    preview = { preview: path, opened: await openPreview(ctx, path) };
  }
  const sendKey = clientSendKey(ctx.envName, groupId, mail);
  const printed = { ...mail, ...requestId !== void 0 ? { booking_request_id: requestId } : {}, client_send_key: sendKey, ...preview };
  if (sub === "compose") {
    output(ctx.deps, printed);
    return;
  }
  if (mail.unresolved.length > 0) {
    output(ctx.deps, printed);
    throw new CliError(`Unresolved variables: ${mail.unresolved.join(", ")} \u2014 fill them with --var name=value (or change the template). Nothing was sent.`);
  }
  if (values.yes !== true) {
    output(ctx.deps, printed);
    confirmGuard(values, `Would POST /v1/groups/${groupId}/booking_messages (env ${ctx.envName}): sends "${mail.subject}" from ${mail.from} to ${mail.to}.`);
  }
  output(ctx.deps, unwrap(await client.post(groupPath(groupId, "/booking_messages"), sendBody(mail, sendKey, requestId)), "message"));
}
function sendBody(mail, sendKey, requestId) {
  return {
    mailbox_id: mail.mailbox_id,
    to_address: mail.to,
    subject: mail.subject,
    body_html: mail.body_html,
    body_text: mail.body_text,
    ...targetParam(mail),
    ...requestId !== void 0 ? { booking_request_id: requestId } : {},
    client_send_key: sendKey
  };
}
async function editMail(ctx, client, groupId, sub, mail, template, requestId) {
  const sending = sub === "send";
  const handoff = mail.target.kind === "contact";
  const outcome = await runEdit(ctx, {
    title: `Mail \u2014 ${template.name}`,
    content: { subject: mail.subject, from: mail.from, to: mail.to, html: mail.body_html },
    submitLabel: sending ? "Envoyer" : "Valider",
    doneMessage: sending ? "Mail envoy\xE9 \u2014 vous pouvez fermer cet onglet." : "C\u2019est not\xE9 \u2014 vous pouvez fermer cet onglet.",
    openInLoon: handoff ? "handoff" : null,
    onSubmit: async (submission) => {
      const edited = applyEdit(mail, submission);
      if (!sending) return { value: { kind: "composed", mail: edited } };
      const blank2 = blankFields(edited.subject, stripSignatureBlock(edited.body_html));
      if (blank2) return { error: `${blank2} \u2014 rien n'a \xE9t\xE9 envoy\xE9.` };
      if (edited.unresolved.length > 0) {
        return { error: `Variables non r\xE9solues : ${edited.unresolved.join(", ")} \u2014 remplacez-les dans le texte. Rien n'a \xE9t\xE9 envoy\xE9.` };
      }
      const sent = await client.post(groupPath(groupId, "/booking_messages"), sendBody(edited, clientSendKey(ctx.envName, groupId, edited), requestId));
      return { value: { kind: "sent", message: unwrap(sent, "message") } };
    },
    onOpenInLoon: handoff ? async (submission) => {
      const edited = applyEdit(mail, submission);
      const created = await client.post(groupPath(groupId, "/booking_message_drafts"), {
        mailbox_id: edited.mailbox_id,
        channel_type: "email",
        to_address: edited.to,
        contact_id: edited.target.id,
        subject: edited.subject,
        body_html: edited.body_html,
        body_text: edited.body_text,
        template_id: edited.template.id,
        ...requestId !== void 0 ? { booking_request_id: requestId } : {},
        signature_id: edited.signature?.id ?? null
      });
      const draftId = created?.draft?.id;
      if (typeof draftId !== "number") return { error: "The draft was not created (no id in the answer)." };
      const url = loonLink(ctx, "draft", draftId);
      return { value: { kind: "draft", draftId, url }, redirect: url };
    } : void 0
  });
  const value = outcome.value;
  if (value.kind === "draft") {
    output(ctx.deps, { handed_off: { draft_id: value.draftId, url: value.url } });
  } else if (value.kind === "sent") {
    output(ctx.deps, value.message);
  } else {
    const edited = value.mail;
    output(ctx.deps, {
      ...edited,
      ...requestId !== void 0 ? { booking_request_id: requestId } : {},
      client_send_key: clientSendKey(ctx.envName, groupId, edited),
      edited: true
    });
  }
}
function normalizeApiPath(path) {
  let rel = path.startsWith("/") ? path : `/${path}`;
  if (rel === "/api" || rel.startsWith("/api/") || rel.startsWith("/api?")) rel = rel.slice(4) || "/";
  return rel === "/v1" || rel.startsWith("/v1/") || rel.startsWith("/v1?") ? rel : `/v1${rel}`;
}
async function cmdApi(ctx, argv) {
  const { values, positionals } = parseCommand(argv, { ...DATA_OPTIONS, ...YES_OPTION, param: { type: "string", multiple: true } });
  const method = positionals[1]?.toUpperCase();
  const rawPath = positionals[2];
  if (!method || !HTTP_METHODS.includes(method) || !rawPath) {
    throw new CliError("Usage: loon api <GET|POST|PUT|PATCH|DELETE> <path> [--data <json>] [--param k=v]");
  }
  let path = normalizeApiPath(rawPath);
  if (method === "DELETE" || /\/(send|test_send|schedule)\/?(\?|$)/.test(path)) {
    const shown = path.replaceAll("{group}", String(ctx.knownGroupId() ?? "{group}"));
    confirmGuard(values, `Would ${method} ${shown} (env ${ctx.envName}).`);
  }
  const body = await readData(values, ctx.deps, false);
  const client = ctx.client();
  if (path.includes("{group}")) path = path.replaceAll("{group}", String(await ctx.groupId()));
  const result = await client.request(method, path, {
    query: parseParams(values.param),
    body
  });
  output(ctx.deps, result);
}
async function cmdSearch(ctx, argv) {
  const { values, positionals } = parseCommand(argv, SEARCH_OPTIONS);
  const sub = positionals[1];
  if (sub === void 0) {
    ctx.deps.stdout(SEARCH_HELP);
    return;
  }
  const { deps } = ctx;
  await runSearch(
    {
      client: () => ctx.client(),
      groupId: () => ctx.groupId(),
      io: { fetch: deps.fetch, sleep: deps.sleep },
      readJson: (file) => readData({ file }, deps, true),
      output: (value) => output(deps, value),
      stderr: deps.stderr,
      fail: (message) => {
        throw new CliError(message);
      },
      now: deps.now
    },
    sub,
    positionals.slice(2),
    values
  );
}
function formatError(error, command) {
  if (error instanceof CliError) return error.message;
  if (error instanceof LoonApiError) {
    if (error.kind === "unauthorized" && command !== "login") return INVALID_TOKEN_MESSAGE;
    if (error.kind === "validation") {
      const errors = error.errors.length > 0 ? error.errors : [error.message];
      return `Error: ${error.message}
errors: ${JSON.stringify(errors, null, 2)}`;
    }
    return `Error: ${error.message}`;
  }
  return `Error: ${error instanceof Error ? error.message : String(error)}`;
}
async function main(argv, overrides = {}) {
  const deps = defaultDeps(overrides);
  let command;
  try {
    const pre = parseArgs({ args: argv, options: GLOBAL_OPTIONS, strict: false, allowPositionals: true });
    command = pre.positionals[0];
    const help = pre.values.help === true;
    if (!command || command === "help") {
      const topic = command === "help" ? pre.positionals[1] : void 0;
      const resource2 = topic ? findResource(topic) : void 0;
      deps.stdout(resource2 ? resourceHelp(resource2) : topic && COMMAND_HELP[topic] || GLOBAL_HELP);
      return 0;
    }
    const resource = findResource(command);
    if (help) {
      if (resource) deps.stdout(resourceHelp(resource));
      else deps.stdout(COMMAND_HELP[command] ?? GLOBAL_HELP);
      return 0;
    }
    const envName = resolveEnv(pre.values.env, deps.env);
    const ctx = new Context(deps, envName, pre.values.group);
    switch (command) {
      case "login":
        await cmdLogin(ctx, argv);
        break;
      case "logout":
        await cmdLogout(ctx, argv);
        break;
      case "whoami":
        await cmdWhoami(ctx, argv);
        break;
      case "groups":
        await cmdGroups(ctx, argv);
        break;
      case "api":
        await cmdApi(ctx, argv);
        break;
      case "mail":
        await cmdMail(ctx, argv);
        break;
      case "search":
        await cmdSearch(ctx, argv);
        break;
      default:
        if (!resource) throw new CliError(`Unknown command "${command}" \u2014 see \`loon --help\``);
        await cmdResource(ctx, resource, argv);
    }
    return 0;
  } catch (error) {
    deps.stderr(`${formatError(error, command)}
`);
    return 1;
  }
}
var lineReader;
async function readLine(question) {
  process.stderr.write(question);
  if (!lineReader) {
    const rl = createInterface({ input: process.stdin, terminal: false });
    lineReader = { rl, lines: rl[Symbol.asyncIterator]() };
  }
  const next = await lineReader.lines.next();
  if (!process.stdin.isTTY) process.stderr.write("\n");
  return next.done ? "" : next.value;
}
function closeLineReader() {
  if (!lineReader) return;
  lineReader.rl.close();
  lineReader = void 0;
  process.stdin.pause();
}
function readHidden(question) {
  closeLineReader();
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(question);
    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.off("end", onEnd);
      stdin.off("error", onError);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    const onEnd = () => {
      cleanup();
      resolve(value);
    };
    const onError = (error) => {
      cleanup();
      reject(new CliError(`Cannot read the terminal: ${error.message}`));
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "") {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === "") {
          cleanup();
          reject(new CliError("Cancelled"));
          return;
        }
        if (ch === "\x7F" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
    stdin.once("end", onEnd);
    stdin.once("error", onError);
  });
}
async function terminalPrompt(question, options = {}) {
  try {
    if (options.hidden && process.stdin.isTTY) return await readHidden(question);
    return await readLine(question);
  } finally {
    if (options.hidden) closeLineReader();
  }
}
async function readAllStdin() {
  const chunks2 = [];
  for await (const chunk of process.stdin) chunks2.push(Buffer.from(chunk));
  return Buffer.concat(chunks2).toString("utf8");
}
function defaultDeps(overrides) {
  const env = overrides.env ?? process.env;
  return {
    env,
    fetch: overrides.fetch ?? globalThis.fetch,
    stdout: overrides.stdout ?? ((text) => process.stdout.write(text)),
    stderr: overrides.stderr ?? ((text) => process.stderr.write(text)),
    configPath: overrides.configPath ?? defaultConfigPath(env),
    hostname: overrides.hostname ?? (() => osHostname().replace(/\.local$/, "")),
    prompt: overrides.prompt ?? terminalPrompt,
    readFile: overrides.readFile ?? ((path) => readFileSync2(path, "utf8")),
    readStdin: overrides.readStdin ?? readAllStdin,
    opener: overrides.opener ?? ((path) => openFile(path)),
    tmpDir: overrides.tmpDir ?? tmpdir2(),
    startEdit: overrides.startEdit ?? startEditSession,
    startLogin: overrides.startLogin ?? startLoginCallback,
    newState: overrides.newState ?? newLoginState,
    sleep: overrides.sleep ?? realSleep,
    now: overrides.now ?? (() => /* @__PURE__ */ new Date())
  };
}

// bin/loon.ts
process.exitCode = await main(process.argv.slice(2));
