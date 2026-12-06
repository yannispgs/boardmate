import { beforeEach, describe, expect, it, vi } from "vitest";

const getClaims = vi.fn();
const mayUseConnector = vi.fn();

vi.mock("@/lib/mcp/user-client", () => ({
  userClient: () => ({ auth: { getClaims } }),
}));
vi.mock("@/lib/mcp/access", () => ({
  mayUseConnector: () => mayUseConnector(),
}));

const { verifyToken } = await import("./verify-token");

const request = new Request("http://localhost/api/mcp");

beforeEach(() => {
  getClaims.mockReset();
  mayUseConnector.mockReset().mockResolvedValue(true);
});

// The account-level checks run against a real stack in
// `tests/integration/mcp-access.test.ts`; this covers what the token says.
describe("verifyToken", () => {
  it("names the OAuth client that obtained the token", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: "u1", exp: 42, client_id: "claude" } },
      error: null,
    });

    expect(await verifyToken(request, "jwt")).toEqual({
      token: "jwt",
      clientId: "claude",
      scopes: [],
      expiresAt: 42,
      extra: { userId: "u1" },
    });
  });

  it("reads a token from the app's own sign-in as the account itself", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: "u1", exp: 42 } },
      error: null,
    });

    expect((await verifyToken(request, "jwt"))?.clientId).toBe("app");
  });

  it("refuses a token whose claims cannot be read", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });

    expect(await verifyToken(request, "jwt")).toBeUndefined();
  });

  it("refuses an account without the right, though its token holds", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: "u1", exp: 42 } },
      error: null,
    });
    mayUseConnector.mockResolvedValue(false);

    expect(await verifyToken(request, "jwt")).toBeUndefined();
  });
});
