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

/** Short human label of a device from its user agent, e.g. « iPhone · Safari ». */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const device = DEVICES.find(([re]) => re.test(ua))?.[1];
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1];
  if (!device || !browser) {
    return "Appareil inconnu";
  }

  return `${device} · ${browser}`;
}
