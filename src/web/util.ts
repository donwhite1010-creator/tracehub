export function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // RFC4122 v4 fallback
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowMs(): number {
  return Date.now();
}

export function parseUTM(search: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!search) return out;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const key of ["source", "medium", "campaign", "content", "term"]) {
    const v = params.get(`utm_${key}`);
    if (v) out[`utm_${key}`] = v;
  }
  return out;
}

const UA_BROWSER = [
  { re: /Edg\/([\d.]+)/, name: "Edge" },
  { re: /Chrome\/([\d.]+)/, name: "Chrome" },
  { re: /Firefox\/([\d.]+)/, name: "Firefox" },
  { re: /Safari\/([\d.]+)/, name: "Safari" },
];

export function uaBrief(ua: string): string {
  let browser = "Unknown";
  for (const b of UA_BROWSER) {
    if (b.re.test(ua)) {
      browser = b.name;
      break;
    }
  }
  let os = "Unknown";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Linux/i.test(ua)) os = "Linux";
  const device = /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "desktop";
  return `${browser}|${os}|${device}`;
}
