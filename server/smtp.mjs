/**
 * 成理校内论坛 · 零依赖原生 SMTP 发信客户端（支持 465 SMTPS / 587 STARTTLS）
 * 兼容 QQ 邮箱、163、阿里云企业邮、腾讯企业邮、Resend、Gmail 等标准 SMTP 服务。
 */
import net from "node:net";
import tls from "node:tls";

function cleanHeader(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

function encodeMimeWord(text) {
  const clean = cleanHeader(text);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function extractAddr(raw) {
  const s = cleanHeader(raw);
  const m = /<([^<>]+)>/.exec(s);
  return (m ? m[1] : s).trim();
}

function dotStuff(text) {
  return String(text || "")
    .replace(/\r?\n/g, "\r\n")
    .replace(/(^|\r\n)\./g, "$1..");
}

function createLineReader(socket) {
  let buffer = "";
  const waiters = [];
  const lines = [];
  let closedErr = null;

  function onData(chunk) {
    buffer += chunk.toString("utf8");
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, "");
      buffer = buffer.slice(idx + 1);
      if (waiters.length) {
        waiters.shift().resolve(line);
      } else {
        lines.push(line);
      }
    }
  }

  function onError(err) {
    closedErr = err;
    while (waiters.length) waiters.shift().reject(err);
  }

  function onClose() {
    if (!closedErr) closedErr = new Error("SMTP connection closed unexpectedly");
    while (waiters.length) waiters.shift().reject(closedErr);
  }

  socket.on("data", onData);
  socket.on("error", onError);
  socket.on("close", onClose);

  function nextLine() {
    if (lines.length) return Promise.resolve(lines.shift());
    if (closedErr) return Promise.reject(closedErr);
    return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
  }

  async function readResponse() {
    const collected = [];
    while (true) {
      const line = await nextLine();
      collected.push(line);
      const m = /^(\d{3})([ -])/.exec(line);
      if (!m) throw new Error(`Invalid SMTP response: ${line}`);
      if (m[2] === " ") {
        return { code: Number(m[1]), lines: collected };
      }
    }
  }

  function detach() {
    socket.off("data", onData);
    socket.off("error", onError);
    socket.off("close", onClose);
  }

  return { readResponse, detach };
}

export function getSmtpConfig(env = process.env) {
  const host = String(env.SMTP_HOST || "").trim();
  const user = String(env.SMTP_USER || "").trim();
  const pass = String(env.SMTP_PASS || "").trim();
  if (!host || !user || !pass) return null;
  const port = Number(env.SMTP_PORT || 465);
  const secure = env.SMTP_SECURE !== undefined
    ? String(env.SMTP_SECURE).toLowerCase() === "true" || env.SMTP_SECURE === "1"
    : port === 465;
  const from = String(env.SMTP_FROM || "").trim() || `成理校内论坛 <${user}>`;
  const allowInsecure = env.SMTP_ALLOW_INSECURE === "1";
  return { host, port, secure, user, pass, from, allowInsecure };
}

export async function sendSmtpMail(cfg, { to, subject, text }) {
  const timeoutMs = Number(cfg.timeoutMs || 10_000);
  const fromHeader = cleanHeader(cfg.from);
  const fromAddr = extractAddr(fromHeader);
  const toAddr = extractAddr(to);
  if (!fromAddr || !toAddr || /[\r\n<>]/.test(fromAddr) || /[\r\n<>]/.test(toAddr)) {
    throw new Error("Invalid email address");
  }

  let socket = await new Promise((resolve, reject) => {
    const s = cfg.secure
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host })
      : net.connect({ host: cfg.host, port: cfg.port });
    const timer = setTimeout(() => {
      s.destroy(new Error("SMTP connect timeout"));
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      s.off("error", onErr);
      resolve(s);
    };
    const onErr = (err) => {
      clearTimeout(timer);
      reject(err);
    };
    s.once(cfg.secure ? "secureConnect" : "connect", onReady);
    s.once("error", onErr);
  });

  socket.setTimeout(timeoutMs, () => socket.destroy(new Error("SMTP socket timeout")));
  let reader = createLineReader(socket);

  async function cmd(line, expectedCodes) {
    socket.write(`${line}\r\n`);
    const resp = await reader.readResponse();
    if (!expectedCodes.includes(resp.code)) {
      throw new Error(`SMTP ${resp.code}: ${resp.lines.join(" | ")}`);
    }
    return resp;
  }

  try {
    const greet = await reader.readResponse();
    if (greet.code !== 220) throw new Error(`SMTP greeting ${greet.code}`);

    const ehlo = await cmd("EHLO cdut-forum.local", [250]);

    if (!cfg.secure && !cfg.allowInsecure) {
      const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
      if (!supportsStartTls) {
        throw new Error("SMTP server does not support STARTTLS");
      }
      await cmd("STARTTLS", [220]);
      reader.detach();
      socket = await new Promise((resolve, reject) => {
        const upgraded = tls.connect({ socket, servername: cfg.host });
        upgraded.once("secureConnect", () => resolve(upgraded));
        upgraded.once("error", reject);
      });
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error("SMTP TLS timeout")));
      reader = createLineReader(socket);
      await cmd("EHLO cdut-forum.local", [250]);
    }

    // AUTH LOGIN
    await cmd("AUTH LOGIN", [334]);
    await cmd(Buffer.from(cfg.user, "utf8").toString("base64"), [334]);
    await cmd(Buffer.from(cfg.pass, "utf8").toString("base64"), [235]);

    await cmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await cmd(`RCPT TO:<${toAddr}>`, [250, 251]);
    await cmd("DATA", [354]);

    const message = [
      `From: ${fromHeader.includes("<") ? `${encodeMimeWord(fromHeader.slice(0, fromHeader.indexOf("<")).trim())} <${fromAddr}>` : `<${fromAddr}>`}`,
      `To: <${toAddr}>`,
      `Subject: ${encodeMimeWord(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      dotStuff(text),
      ".",
    ].join("\r\n");

    await cmd(message, [250]);
    try { await cmd("QUIT", [221]); } catch {}
  } finally {
    reader.detach();
    socket.end();
    socket.destroy();
  }
}
