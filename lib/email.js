function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function confirmationBody(order) {
  const sub = require("./subscription");
  const subSrc = /азбука/i.test(order.productTitle || "") ? "azbuka" : "svet";
  const lines = [
    "Здраво " + (order.name || "") + ",",
    "",
    "Ја примивме нарачката за " + (order.productTitle || "652 комбинации") + ".",
    "Пакет: " + order.planName,
    "Цена: " + order.label,
    "Плаќање: " + (order.paymentLabel || "")
  ];
  if (order.downloadUrl) {
    lines.push(
      "",
      "Линкот за симнување останува активен. Ако не го симнеш PDF-от веднаш, отвори го повторно:",
      order.downloadUrl
    );
  }
  if (order.notice) lines.push("", order.notice);
  lines.push("", sub.offerText(subSrc, order.email));
  lines.push("", "Свет на децата");
  const text = lines.join("\n");
  const html = [
    "<p>Здраво " + escapeHtml(order.name) + ",</p>",
    "<p>Ја примивме нарачката за " + escapeHtml(order.productTitle || "652 комбинации") + ".</p>",
    "<p><strong>Пакет:</strong> " + escapeHtml(order.planName) + "<br>",
    "<strong>Цена:</strong> " + escapeHtml(order.label) + "<br>",
    "<strong>Плаќање:</strong> " + escapeHtml(order.paymentLabel) + "</p>"
  ];
  if (order.downloadUrl) {
    html.push(
      "<p>Линкот за симнување останува активен. Ако не го симнеш PDF-от веднаш, отвори го повторно:</p>",
      "<p><a href=\"" + escapeHtml(order.downloadUrl) + "\">Симни го PDF-от</a></p>"
    );
  }
  if (order.notice) html.push("<p>" + escapeHtml(order.notice) + "</p>");
  html.push(sub.offerHtml(subSrc, order.email));
  html.push("<p>Свет на децата</p>");
  return { text, html: html.join("") };
}

function openSmtp() {
  const tls = require("tls");
  const host = process.env.EMAIL_HOST || "smtpout.secureserver.net";
  const port = Number(process.env.EMAIL_PORT || 465);
  const socket = tls.connect({ host: host, port: port, servername: host });
  let buffer = "";
  const waiters = [];
  const pending = [];
  function pump() {
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) {
      if (/^\d{3} /.test(line)) pending.push(line);
    }
    while (pending.length && waiters.length) {
      const line = pending.shift();
      const waiter = waiters.shift();
      const code = Number(line.slice(0, 3));
      if (code >= 400) waiter.reject(new Error(line));
      else waiter.resolve(line);
    }
  }
  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    pump();
  });
  function read() {
    return new Promise((resolve, reject) => {
      waiters.push({ resolve: resolve, reject: reject });
      socket.once("error", reject);
      pump();
    });
  }
  function write(line) {
    socket.write(line + "\r\n");
  }
  return { socket: socket, read: read, write: write };
}

const DEFAULT_FROM = "Свет на децата <radost@svetnadecata.com>";

function encodeWord(text) {
  return "=?UTF-8?B?" + Buffer.from(String(text), "utf8").toString("base64") + "?=";
}

// Build an RFC 5322 / RFC 2047 safe From header from "Name <addr>" or a bare address.
// Raw non-ASCII (Cyrillic) display names are rejected by Yahoo with
// "554 From header is invalid or contains unacceptable characters".
function parseAddress(value) {
  const raw = String(value || DEFAULT_FROM).trim();
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
  if (m) return { name: m[1].trim(), address: m[2].trim() };
  return { name: "", address: raw.replace(/[<>"\s]/g, "") };
}

function formatAddress(value) {
  const a = parseAddress(value);
  if (!a.name) return "<" + a.address + ">";
  const name = /^[\x20-\x7e]*$/.test(a.name)
    ? "\"" + a.name.replace(/["\\]/g, "") + "\""
    : encodeWord(a.name);
  return name + " <" + a.address + ">";
}

function buildMessage({ from, to, subject, text, html, msgId, date }) {
  const payload = Buffer.from(html || text || "").toString("base64").replace(/(.{1,76})/g, "$1\r\n");
  return [
    "Message-ID: <" + msgId + ">",
    "Date: " + (date || new Date()).toUTCString(),
    "From: " + formatAddress(from),
    "To: <" + parseAddress(to).address + ">",
    "Subject: " + encodeWord(subject || ""),
    "MIME-Version: 1.0",
    "Content-Type: " + (html ? "text/html" : "text/plain") + "; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    payload
  ].join("\r\n").replace(/^\./gm, "..");
}

async function sendViaSmtp({ from, to, subject, text, html }) {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASSWORD;
  const smtp = openSmtp();
  await new Promise((resolve, reject) => {
    smtp.socket.once("secureConnect", resolve);
    smtp.socket.once("error", reject);
  });
  await smtp.read();
  smtp.write("EHLO svetnadecata.com");
  await smtp.read();
  smtp.write("AUTH LOGIN");
  await smtp.read();
  smtp.write(Buffer.from(user).toString("base64"));
  await smtp.read();
  smtp.write(Buffer.from(pass).toString("base64"));
  await smtp.read();
  const fromAddress = parseAddress(from).address;
  // Envelope sender must be the authenticated mailbox (GoDaddy rejects/flags mismatches).
  smtp.write("MAIL FROM:<" + (user || fromAddress) + ">");
  await smtp.read();
  smtp.write("RCPT TO:<" + parseAddress(to).address + ">");
  await smtp.read();
  smtp.write("DATA");
  await smtp.read();
  const msgId = Date.now().toString(36) + "." + Math.random().toString(36).slice(2) + "@svetnadecata.com";
  const message = buildMessage({ from, to, subject, text, html, msgId });
  smtp.socket.write(message + "\r\n.\r\n");
  const accepted = await smtp.read();
  smtp.write("QUIT");
  smtp.socket.end();
  return accepted + " <" + msgId + ">";
}

async function sendOrderConfirmation(order) {
  const to = order && order.email;
  if (!to) return { ok: false, skipped: true };
  const from = process.env.ORDER_FROM || DEFAULT_FROM;
  const body = confirmationBody(order);
  if (process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASSWORD) {
    try {
      await sendViaSmtp({
        from: from,
        to: to,
        subject: "Потврда за нарачка — " + (order.productTitle || "652 комбинации"),
        text: body.text,
        html: body.html
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message || "Е-поштата не се испрати." };
    }
  }
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, skipped: true };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: from,
      to: [to],
      subject: "Потврда за нарачка — " + (order.productTitle || "652 комбинации"),
      text: body.text,
      html: body.html
    })
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    return { ok: false, error: (data && data.message) || "Е-поштата не се испрати." };
  }
  return { ok: true };
}

const DELIVERY_SUBJECT = "Линк за PDF — 652 комбинации";

// Same voice as the paid-PDF confirmation: the link stays active, open it again from the mail.
function deliveryPdfBody(order) {
  const name = String(order && order.name || "").trim();
  const hello = name ? "Здраво " + name + "," : "Здраво,";
  const url = String(order && order.downloadUrl || "");
  const title = String(order && order.productTitle || "").trim() || "652 комбинации";
  const text = [
    hello,
    "",
    "Пратката за " + title + " е испорачана.",
    "Линкот за симнување останува активен. Ако не го симнеш PDF-от веднаш, отвори го повторно:",
    url,
    "",
    "Свет на децата"
  ].join("\n");
  const html = [
    "<p>" + escapeHtml(hello) + "</p>",
    "<p>Пратката за " + escapeHtml(title) + " е испорачана.</p>",
    "<p>Линкот за симнување останува активен. Ако не го симнеш PDF-от веднаш, отвори го повторно:</p>",
    "<p><a href=\"" + escapeHtml(url) + "\">Симни го PDF-от</a></p>",
    "<p>Свет на децата</p>"
  ].join("");
  return { text: text, html: html };
}

module.exports = {
  sendOrderConfirmation,
  sendViaSmtp,
  escapeHtml,
  buildMessage,
  formatAddress,
  parseAddress,
  confirmationBody,
  deliveryPdfBody,
  DELIVERY_SUBJECT,
  DEFAULT_FROM
};
