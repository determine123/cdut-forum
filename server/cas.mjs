/**
 * 成都理工大学统一身份认证（砚湖易办 CAS 2.0 / 3.0）服务端协议模块
 *
 * 合规不变量：
 * - 密码仅在学校官方认证页（cas.paas.cdut.edu.cn）输入，本服务端永不接触密码；
 * - 学号/工号仅用于单向加盐 HMAC-SHA256 映射固定匿名号，绝不明文落盘或写入客户端日志；
 * - 回调地址（CAS_CALLBACK_URL）必须严格等于向网信处登记的白名单值，防止开放重定向。
 */
import { createHmac } from "node:crypto";

export const DEFAULT_CAS_BASE = "https://cas.paas.cdut.edu.cn/cas";

export function getCasConfig(env = process.env) {
  const enabled = String(env.CAS_ENABLED || "").toLowerCase() === "true" || env.CAS_ENABLED === "1";
  const callbackUrl = String(env.CAS_CALLBACK_URL || "").trim();
  if (!enabled || !callbackUrl) return null;

  let parsedCallback;
  try {
    parsedCallback = new URL(callbackUrl);
  } catch {
    return null;
  }
  if (parsedCallback.protocol !== "https:" && parsedCallback.protocol !== "http:") {
    return null;
  }

  const baseUrl = String(env.CAS_BASE_URL || DEFAULT_CAS_BASE).trim().replace(/\/+$/, "");
  const validatePath = String(env.CAS_VALIDATE_PATH || "/serviceValidate").trim();
  const salt = String(env.CAS_ACCOUNT_SALT || "").trim();
  const frontendUrl = String(env.CAS_FRONTEND_URL || "").trim().replace(/\/+$/, "") || parsedCallback.origin;

  return {
    enabled: true,
    baseUrl,
    validatePath: validatePath.startsWith("/") ? validatePath : `/${validatePath}`,
    callbackUrl,
    frontendUrl,
    salt,
  };
}

export function buildCasLoginUrl(cfg) {
  return `${cfg.baseUrl}/login?service=${encodeURIComponent(cfg.callbackUrl)}`;
}

export function buildCasValidateUrl(cfg, ticket) {
  return `${cfg.baseUrl}${cfg.validatePath}?ticket=${encodeURIComponent(ticket)}&service=${encodeURIComponent(cfg.callbackUrl)}&format=JSON`;
}

export function buildCasLogoutUrl(cfg) {
  return `${cfg.baseUrl}/logout?service=${encodeURIComponent(cfg.frontendUrl + "/")}`;
}

export function hashCasAccount(salt, account) {
  return createHmac("sha256", String(salt || "cdut-cas-default-salt"))
    .update(String(account || "").trim())
    .digest("hex");
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function flattenAttributes(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v) && v.length) out[k] = String(v[0]);
    else if (v !== null && v !== undefined) out[k] = String(v);
  }
  return out;
}

/**
 * 解析 CAS 2.0 / 3.0 校验响应（同时兼容 JSON 与 XML 格式）
 */
export function parseCasResponse(body) {
  const text = String(body || "").trim();
  if (!text) throw new Error("CAS 校验响应为空");

  // 1. JSON 格式（format=JSON）
  if (text.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("CAS 响应不是合法 JSON");
    }
    const sr = parsed?.serviceResponse;
    if (!sr || typeof sr !== "object") throw new Error("CAS JSON 缺少 serviceResponse");
    if (sr.authenticationSuccess) {
      const user = String(sr.authenticationSuccess.user || "").trim();
      if (!user) throw new Error("CAS 成功响应缺少用户标识");
      const attributes = flattenAttributes(sr.authenticationSuccess.attributes);
      return {
        account: user,
        identityType: attributes.userType || attributes.identity || attributes.role || attributes.type || "",
        department: attributes.dept || attributes.department || attributes.org || "",
        attributes,
      };
    }
    if (sr.authenticationFailure) {
      const code = sr.authenticationFailure.code || "INVALID_TICKET";
      throw new Error(`CAS 校验失败：${code}`);
    }
    throw new Error("CAS 响应不含认证结果");
  }

  // 2. XML 格式（标准 CAS 2.0 / 3.0 回退）
  const failMatch = /<cas:authenticationFailure(?:\s+code=["']([^"']+)["'])?[^>]*>/i.exec(text);
  if (failMatch) {
    throw new Error(`CAS 校验失败：${failMatch[1] || "INVALID_TICKET"}`);
  }

  const successBlock = /<cas:authenticationSuccess>([\s\S]*?)<\/cas:authenticationSuccess>/i.exec(text);
  if (!successBlock) {
    throw new Error("CAS 响应不含 authenticationSuccess");
  }

  const userMatch = /<cas:user>([\s\S]*?)<\/cas:user>/i.exec(successBlock[1]);
  const user = userMatch ? decodeXmlEntities(userMatch[1]).trim() : "";
  if (!user) throw new Error("CAS XML 响应缺少 cas:user");

  const attributes = {};
  const attrBlock = /<cas:attributes>([\s\S]*?)<\/cas:attributes>/i.exec(successBlock[1]);
  if (attrBlock) {
    const tagRe = /<cas:([A-Za-z0-9_.-]+)>([\s\S]*?)<\/cas:\1>/g;
    let m;
    while ((m = tagRe.exec(attrBlock[1])) !== null) {
      if (!(m[1] in attributes)) {
        attributes[m[1]] = decodeXmlEntities(m[2]).trim();
      }
    }
  }

  return {
    account: user,
    identityType: attributes.userType || attributes.identity || attributes.role || attributes.type || "",
    department: attributes.dept || attributes.department || attributes.org || "",
    attributes,
  };
}

/**
 * 将学校 CAS 返回的身份类别映射到论坛角色（undergrad / grad / faculty / alumni）
 */
export function mapCasRole(identity) {
  const raw = `${identity?.identityType || ""} ${identity?.attributes?.eduPersonAffiliation || ""}`.toLowerCase();
  if (/教|师|职|faculty|teacher|staff|employee/.test(raw)) return "faculty";
  if (/研|硕|博|grad|master|phd|doctor/.test(raw)) return "grad";
  if (/校友|毕业|alumni/.test(raw)) return "alumni";
  return "undergrad";
}

/**
 * 服务端调用 CAS serviceValidate 校验一次性 ticket
 */
export async function validateCasTicket(cfg, ticket, fetchImpl = fetch) {
  const cleanTicket = String(ticket || "").trim();
  if (!cleanTicket || cleanTicket.length > 256 || !/^[A-Za-z0-9._-]+$/.test(cleanTicket)) {
    throw new Error("ticket 格式无效");
  }
  const url = buildCasValidateUrl(cfg, cleanTicket);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json, application/xml, text/xml" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`CAS 校验接口返回 HTTP ${res.status}`);
    }
    const body = await res.text();
    return parseCasResponse(body);
  } finally {
    clearTimeout(timer);
  }
}
