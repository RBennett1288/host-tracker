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

// Only bookings made with you: "... arrives ...". Your own trips are skipped.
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
