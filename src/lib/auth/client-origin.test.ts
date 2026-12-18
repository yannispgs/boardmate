import { describe, expect, it } from "vitest";

import { clientOrigin } from "./client-origin";

describe("clientOrigin", () => {
  it("reads the visitor's IP, country, city and browser from Vercel's headers", () => {
    expect(
      clientOrigin(
        new Headers({
          "x-forwarded-for": "198.51.100.4",
          "x-vercel-ip-country": "FR",
          "x-vercel-ip-city": "Lyon",
          "user-agent": "Mozilla/5.0 Test",
        }),
      ),
    ).toEqual({
      ip: "198.51.100.4",
      country: "FR",
      city: "Lyon",
      userAgent: "Mozilla/5.0 Test",
    });
  });

  it("decodes the city, which Vercel sends percent-encoded", () => {
    expect(
      clientOrigin(new Headers({ "x-vercel-ip-city": "Saint-%C3%89tienne" }))
        .city,
    ).toBe("Saint-Étienne");
  });

  it("keeps a city that is not valid percent-encoding as it came", () => {
    expect(clientOrigin(new Headers({ "x-vercel-ip-city": "100%" })).city).toBe(
      "100%",
    );
  });

  it("takes the first address of x-forwarded-for: the visitor, not a proxy", () => {
    expect(
      clientOrigin(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })).ip,
    ).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip", () => {
    expect(clientOrigin(new Headers({ "x-real-ip": "1.2.3.4" })).ip).toBe(
      "1.2.3.4",
    );
  });

  it("drops an IP that is not one, so the database never has to parse it", () => {
    expect(
      clientOrigin(new Headers({ "x-forwarded-for": "unknown, 1.2.3.4" })).ip,
    ).toBeNull();
  });

  it("answers null for everything without headers (local dev)", () => {
    expect(clientOrigin(new Headers())).toEqual({
      ip: null,
      country: null,
      city: null,
      userAgent: null,
    });
  });
});
