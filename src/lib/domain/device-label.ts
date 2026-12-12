const DEVICES: ReadonlyArray<readonly [RegExp, string]> = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];

// Order matters: Edge's UA also says Chrome/ and Safari/, Chrome's also says
// Safari/, so the most specific token has to win.
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg\//, "Edge"],
  [/Firefox\//, "Firefox"],
  [/CriOS\/|Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

function firstMatch(
  patterns: ReadonlyArray<readonly [RegExp, string]>,
  userAgent: string | null,
): string | undefined {
  return patterns.find(([re]) => re.test(userAgent ?? ""))?.[1];
}

/** Short human label of a device from its user agent, e.g. « iPhone · Safari ». */
export function deviceLabel(userAgent: string | null): string {
  const device = firstMatch(DEVICES, userAgent);
  const browser = firstMatch(BROWSERS, userAgent);

  // A home-screen PWA or an in-app webview names its device but no browser.
  if (device && browser) {
    return `${device} · ${browser}`;
  }

  return device ?? browser ?? "Appareil inconnu";
}
