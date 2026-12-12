import { describe, expect, it } from "vitest";

import { deviceLabel } from "./device-label";

describe("deviceLabel", () => {
  it("names an iPhone with Safari", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");
  });

  it("names an iPhone with Chrome (CriOS)", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Chrome");
  });

  it("names an Android with Chrome", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Chrome");
  });

  it("names a Mac with Firefox", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0",
      ),
    ).toBe("Mac · Firefox");
  });

  it("names Windows with Edge even though its UA also says Chrome and Safari", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
      ),
    ).toBe("Windows · Edge");
  });

  it("names a Linux desktop with Chrome", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      ),
    ).toBe("Linux · Chrome");
  });

  it("names an iPad", () => {
    expect(
      deviceLabel("Mozilla/5.0 (iPad; CPU OS 17_0) AppleWebKit Safari/604.1"),
    ).toBe("iPad · Safari");
  });

  it("names the device alone when the browser is not recognised (iOS home-screen PWA)", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      ),
    ).toBe("iPhone");
  });

  it("names the device alone for an Android webview without a browser token", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      ),
    ).toBe("Android");
  });

  it("names the browser alone when the device is not recognised", () => {
    expect(deviceLabel("Mozilla/5.0 (X11; CrOS) Chrome/120.0.0.0")).toBe(
      "Chrome",
    );
  });

  it.each([null, "", "curl/8.0"])("falls back for %j", ua => {
    expect(deviceLabel(ua)).toBe("Appareil inconnu");
  });
});
