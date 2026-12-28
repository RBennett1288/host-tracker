// What a host pastes into script.google.com (see app/gmail). It runs in their own Google
// account, looks only at Airbnb's booking confirmations, and can't change or send email.

export const MANIFEST = `{
  "timeZone": "Australia/Sydney",
  "runtimeVersion": "V8",
  "exceptionLogging": "STACKDRIVER",
  "dependencies": {
    "enabledAdvancedServices": [
      { "userSymbol": "Gmail", "serviceId": "gmail", "version": "v1" }
    ]
  },
  "oauthScopes": [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp"
  ]
}
`;

const READERS = `// Only bookings made with you: "... arrives ...". Your own trips are skipped.
function read(id) {
  const mail = Gmail.Users.Messages.get("me", id, { format: "full" }).payload;
  const subject = (mail.headers.find((h) => h.name.toLowerCase() === "subject") || {}).value || "";
  if (!/ arrives /i.test(subject)) return null;
  const plain = part(mail, "text/plain");
  const text = /confirmation code/i.test(plain) ? plain : part(mail, "text/html")
    .replace(/<(style|script|head)[\\s\\S]*?<\\/\\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  return { subject: subject, text: text.replace(/https?:\\S+/g, " ").replace(/\\s+/g, " ").slice(0, 20000) };
}

function part(p, type) {
  if (p.mimeType === type && p.body && p.body.data) {
    const data = typeof p.body.data === "string" ? Utilities.base64DecodeWebSafe(p.body.data) : p.body.data;
    return Utilities.newBlob(data).getDataAsString("UTF-8");
  }
  for (const child of p.parts || []) {
    const found = part(child, type);
    if (found) return found;
  }
  return "";
}
`;

export const gmailScript = (app: string, key: string) => `// Host Tracker helper. Keep this private: the key below belongs to you.
const APP = ${JSON.stringify(app)};
const KEY = ${JSON.stringify(key)};

// Press Run once. After that it checks every hour by itself.
function start() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteAllProperties();
  const done = check();
  ScriptApp.newTrigger("check").timeBased().everyHours(1).create();
  console.log("All set! Read " + done.read + " Airbnb emails and filled in " + done.filled + " stays.");
}

function check() {
  const store = PropertiesService.getScriptProperties();
  const now = Math.floor(Date.now() / 1000), day = 86400;
  const last = Number(store.getProperty("last"));
  // Looks back a few days each time, in case an email beat the calendar.
  const since = last ? last - 3 * day : now - 400 * day;
  const q = 'from:airbnb.com subject:"reservation confirmed" after:' + since;
  const total = { read: 0, filled: 0 };
  let page;
  do {
    const list = Gmail.Users.Messages.list("me", { q: q, maxResults: 25, pageToken: page });
    const emails = (list.messages || []).map((m) => read(m.id)).filter(Boolean);
    const res = UrlFetchApp.fetch(APP + "/api/mail", {
      method: "post", contentType: "application/json", headers: { "x-mail-key": KEY },
      payload: JSON.stringify({ emails: emails }), muteHttpExceptions: true,
    });
    if (res.getResponseCode() === 401) throw new Error("Host Tracker didn't accept the key. Make a new helper in the app and paste it here.");
    if (res.getResponseCode() !== 200) throw new Error("Host Tracker didn't answer (" + res.getResponseCode() + "). It will try again within the hour.");
    const r = JSON.parse(res.getContentText());
    total.read += r.read;
    total.filled += r.filled;
    page = list.nextPageToken;
  } while (page);
  store.setProperty("last", String(now));
  return total;
}

${READERS}`;

// ---- "Connect Gmail": the same reader, published once as a web app (see google/README.md). It
// runs as whoever opens it, so each host only ever connects their own Gmail. It makes the key
// itself and hands it over in the link back, which the signed-in host has to confirm.

export const CONNECT_MANIFEST = JSON.stringify({ ...JSON.parse(MANIFEST), webapp: { access: "ANYONE", executeAs: "USER_ACCESSING" } }, null, 2) + "\n";

/** The published script's address, or nothing if it isn't one. */
export const connectUrl = (url = "") => (/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.trim()) ? url.trim() : "");

export const connectScript = (app: string) => `// Host Tracker: Connect Gmail. Published once, used by every host (see google/README.md).
const APP = ${JSON.stringify(app)};

// The page a host sees after allowing access.
function doGet() {
  // Google lets people untick permissions. This asks again until it has them all.
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  let body;
  try {
    const key = connect();
    body = "<h1>Nearly done</h1><p>Google has said yes. Tap Finish to go back to Host Tracker.</p>" +
      '<p><a class="go" target="_blank" href="' + APP + "/gmail#" + key + '">Finish</a></p>' +
      "<p>If Host Tracker asks you to sign in, do that, then come back to this page and tap Finish again.</p>";
  } catch (e) {
    console.error(e);
    body = "<h1>That didn't work</h1><p>Go back to Host Tracker and tap Connect Gmail again. When Google asks, tick every box.</p>";
  }
  return HtmlService.createHtmlOutput("<style>body{font:18px/1.5 system-ui,sans-serif;color:#12343b;max-width:30em;margin:0 auto;padding:24px}" +
    ".go{display:inline-block;background:#c93d27;color:#fff;font-weight:700;text-decoration:none;padding:14px 36px;border-radius:99px}</style>" + body)
    .setTitle("Host Tracker").addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function connect() {
  Gmail.Users.Messages.list("me", { maxResults: 1 }); // stops here if it can't read the mail
  const mine = PropertiesService.getUserProperties();
  const key = mine.getProperty("key") || Utilities.getUuid() + Utilities.getUuid();
  mine.setProperties({ key: key, made: String(Date.now()) });
  mine.deleteProperty("last"); // so the next check looks back at everything
  clearTimers();
  ScriptApp.newTrigger("first").timeBased().after(60 * 1000).create();
  ScriptApp.newTrigger("check").timeBased().everyHours(1).create();
  return key;
}

const clearTimers = (only) => ScriptApp.getProjectTriggers().forEach((t) => {
  if (!only || t.getHandlerFunction() === only) ScriptApp.deleteTrigger(t);
});

function first() {
  clearTimers("first");
  check();
}

function check() {
  const mine = PropertiesService.getUserProperties(), key = mine.getProperty("key");
  const last = Number(mine.getProperty("last")), now = Math.floor(Date.now() / 1000), day = 86400;
  // Knocks first with nothing in hand: no email leaves Google until the host has tapped Finish.
  const hello = key ? post(key, []) : 401;
  if (hello === 401) {
    // Disconnected in Host Tracker, or never finished: stop for good.
    if (!key || last || Date.now() - Number(mine.getProperty("made")) > day * 1000) {
      clearTimers();
      mine.deleteAllProperties();
    }
    return;
  }
  if (hello !== 200) return; // the next hourly check tries again
  // Looks back a few days each time, in case an email beat the calendar.
  const since = last ? last - 3 * day : now - 400 * day;
  const q = 'from:airbnb.com subject:"reservation confirmed" after:' + since;
  let page;
  do {
    const list = Gmail.Users.Messages.list("me", { q: q, maxResults: 25, pageToken: page });
    const emails = (list.messages || []).map((m) => read(m.id)).filter(Boolean);
    if (emails.length && post(key, emails) !== 200) return;
    page = list.nextPageToken;
  } while (page);
  mine.setProperty("last", String(now));
}

function post(key, emails) {
  return UrlFetchApp.fetch(APP + "/api/mail", {
    method: "post", contentType: "application/json", headers: { "x-mail-key": key },
    payload: JSON.stringify({ emails: emails }), muteHttpExceptions: true,
  }).getResponseCode();
}

${READERS}`;
