import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.hoisted(() => vi.fn());
const verifyOtp = vi.hoisted(() => vi.fn());
const depositLoginPass = vi.hoisted(() => vi.fn());
const retireCurrentAddressCode = vi.hoisted(() => vi.fn());
const revokeLoginPass = vi.hoisted(() => vi.fn());
const loginPassSecret = vi.hoisted(() => vi.fn());
const reportAppRefusal = vi.hoisted(() => vi.fn());
const getUser = vi.hoisted(() => vi.fn());
const OLD = "old@example.com";
const NEW = "new@example.com";

vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { updateUser, getUser },
  }),
}));
// The codes are verified by a bare client, never the visitor's own.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { verifyOtp } }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Mozilla/5.0 Test" }),
}));
vi.mock("@/lib/env", () => ({
  requirePublicEnv: () => ({
    supabaseUrl: "http://127.0.0.1:54321",
    supabaseAnonKey: "anon",
  }),
}));
vi.mock("@/lib/auth/login-pass", () => ({
  depositLoginPass,
  loginPassSecret,
  reportAppRefusal,
  retireCurrentAddressCode,
  revokeLoginPass,
}));

import {
  confirmEmailCodes,
  type EmailChangeState,
  resendCodes,
  startEmailChange,
} from "./email-change";
import { signOldAddressProof } from "./email-change-proof";

const WAIT = "Patiente 59 s avant de redemander des codes.";
const FAILED = "Envoi impossible pour le moment. Réessaie dans un instant.";
const pause = (seconds: number) => ({
  code: "over_email_send_rate_limit",
  message: `For security purposes, you can only request this after ${seconds} seconds.`,
});
const PAUSE = pause(59);

/** The account, a change to the new address under way. */
const USER = {
  id: "user-1",
  email: OLD,
  new_email: NEW,
  // To the microsecond, as Supabase Auth gives it.
  email_change_sent_at: new Date().toISOString().replace("Z", "456Z"),
};
const userIs = (user: Partial<typeof USER> | null) => ({ data: { user } });

beforeEach(() => {
  loginPassSecret.mockReset();
  loginPassSecret.mockReturnValue("secret");
  getUser.mockReset();
  getUser.mockResolvedValue(userIs(USER));
});

function newAddressForm(): FormData {
  const form = new FormData();
  form.set("email", NEW);

  return form;
}

describe("email change: GoTrue send rate limit", () => {
  beforeEach(() => {
    updateUser.mockReset();
    updateUser.mockResolvedValue({ error: PAUSE });
  });

  // Never the code screen, though the change to this address is under way: both
  // its fields would be open again, with no trace of a code already confirmed.
  it("says how long is left when starting again for the same address", async () => {
    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: WAIT,
    });
  });

  it("tells the wait in minutes once it is a minute or more", async () => {
    updateUser.mockResolvedValue({ error: pause(241) });

    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: "Patiente 5 min avant de redemander des codes.",
    });
  });

  it("says how long is left when resending, keeping the proof", async () => {
    expect(
      await resendCodes({
        step: "codes",
        newEmail: "new@example.com",
        oldProof: "proof",
      }),
    ).toEqual({
      step: "codes",
      newEmail: "new@example.com",
      oldProof: "proof",
      error: WAIT,
    });
  });
});

describe("email change: the global cap on mails", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateUser.mockReset();
  });

  // Same code as the per-address pause, another message: a real failure, not
  // « wait a while », and one that is logged.
  it.each([
    ["the global cap", "email rate limit exceeded"],
    ["a wording it does not know", "Try again later"],
  ])("is a failure, logged, for %s", async (_name, message) => {
    updateUser.mockResolvedValue({
      error: { code: "over_email_send_rate_limit", status: 429, message },
    });
    const form = new FormData();
    form.set("email", "new@example.com");

    expect(await startEmailChange({ step: "idle" }, form)).toEqual({
      step: "idle",
      error: FAILED,
    });
    expect(console.error).toHaveBeenCalledWith(
      "account: email change codes not sent",
      { code: "over_email_send_rate_limit", status: 429, message },
    );
  });
});

describe("email change: what is logged", () => {
  it("never holds the address a message quotes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateUser.mockReset();
    updateUser.mockResolvedValue({
      error: {
        code: "email_address_invalid",
        status: 400,
        message: 'Email address "new@example.com" is invalid',
      },
    });

    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: FAILED,
    });
    expect(console.error).toHaveBeenCalledWith(
      "account: email change codes not sent",
      { code: "email_address_invalid", status: 400 },
    );
  });
});

describe("email change: both codes in one submission", () => {
  const AT_CODES: EmailChangeState = { step: "codes", newEmail: NEW };
  const INVALID_NEW =
    "Code de ta nouvelle adresse invalide ou expiré. Vérifie l'e-mail reçu.";
  const STALE =
    "Ces codes ne sont plus valables. Renvoie les codes pour recommencer.";
  const UNAVAILABLE =
    "Vérification impossible pour le moment. Réessaie dans un instant.";
  const ACCEPTED = { data: { session: null }, error: null };
  const EXPIRED = {
    data: { session: null },
    error: { status: 403, code: "otp_expired", message: "Token has expired" },
  };
  const REFUSED = {
    data: { session: null },
    error: { status: 500, message: "Error confirm email" },
  };
  const OUTAGES = [
    ["Supabase Auth fails", { status: 500, message: "Unexpected failure" }],
    ["Supabase Auth is unreachable", { status: 0, message: "fetch failed" }],
    ["no answer has a status", { message: "fetch failed" }],
  ] as const;
  const proof = () =>
    signOldAddressProof({
      userId: USER.id,
      oldEmail: OLD,
      newEmail: NEW,
      sentAt: USER.email_change_sent_at,
    });

  function codes(oldCode: string, newCode: string): FormData {
    const form = new FormData();
    form.set("oldCode", oldCode);
    form.set("newCode", newCode);

    return form;
  }

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    verifyOtp.mockReset();
    depositLoginPass.mockReset();
    depositLoginPass.mockResolvedValue("ok");
    retireCurrentAddressCode.mockReset();
    revokeLoginPass.mockReset();
    reportAppRefusal.mockReset();
  });

  it("retires the current address's code, then deposits the pass, between the two codes", async () => {
    verifyOtp.mockResolvedValue(ACCEPTED);
    getUser
      .mockResolvedValueOnce(userIs(USER))
      .mockResolvedValueOnce(userIs({ id: USER.id, email: NEW }));

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ step: "done", newEmail: NEW });
    expect(verifyOtp.mock.calls.map(([sent]) => sent)).toEqual([
      { email: OLD, token: "111111", type: "email_change" },
      { email: NEW, token: "222222", type: "email_change" },
    ]);
    expect(depositLoginPass).toHaveBeenCalledExactlyOnceWith({
      via: "email_change",
      email: OLD,
      change: expect.objectContaining({
        newEmail: NEW,
        sentAt: USER.email_change_sent_at,
      }),
    });
    const [first, second] = verifyOtp.mock.invocationCallOrder;
    const [retired] = retireCurrentAddressCode.mock.invocationCallOrder;
    const [deposited] = depositLoginPass.mock.invocationCallOrder;
    expect(retireCurrentAddressCode).toHaveBeenCalledExactlyOnceWith(OLD);
    const order = [first, retired, deposited, second];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  // The date is the one read before any code is verified, or the signed proof's.
  it.each([
    ["with both codes", () => AT_CODES, "111111", 2],
    ["with the proof", () => ({ ...AT_CODES, oldProof: proof() }), "", 1],
  ])(
    "names the send that was proven: %s",
    async (_name, state, oldCode, verified) => {
      verifyOtp.mockResolvedValue(ACCEPTED);
      getUser.mockResolvedValueOnce(userIs(USER)).mockResolvedValue(
        userIs({
          ...USER,
          email_change_sent_at: new Date(Date.now() + 2000).toISOString(),
        }),
      );

      await confirmEmailCodes(state(), codes(oldCode, "222222"));

      expect(verifyOtp).toHaveBeenCalledTimes(verified);
      expect(getUser.mock.invocationCallOrder[0]).toBeLessThan(
        verifyOtp.mock.invocationCallOrder[0],
      );
      expect(depositLoginPass.mock.calls[0][0].change.sentAt).toBe(
        USER.email_change_sent_at,
      );
    },
  );

  it("does nothing with a proof once other codes were sent", async () => {
    getUser.mockResolvedValue(
      userIs({ ...USER, email_change_sent_at: new Date().toISOString() }),
    );

    expect(
      await confirmEmailCodes(
        { ...AT_CODES, oldProof: proof() },
        codes("", "222222"),
      ),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(retireCurrentAddressCode).not.toHaveBeenCalled();
    expect(depositLoginPass).not.toHaveBeenCalled();
  });

  it.each([
    ["the pass cannot be deposited", depositLoginPass],
    ["the code cannot be retired", retireCurrentAddressCode],
  ])(
    "answers with an ordinary error, not a crash, when %s",
    async (_name, call) => {
      verifyOtp.mockResolvedValue(ACCEPTED);
      call.mockRejectedValue(new Error("rpc down"));

      expect(
        await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
      ).toEqual({ ...AT_CODES, oldProof: proof(), error: UNAVAILABLE });
      // The current address's code only: the new one still serves.
      expect(verifyOtp).toHaveBeenCalledTimes(1);
    },
  );

  it("uses no code when the server's secret is missing", async () => {
    loginPassSecret.mockImplementation(() => {
      throw new Error("Missing LOGIN_PASS_SECRET");
    });

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, error: UNAVAILABLE });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("kills the pass when the new address's code fails, and keeps the proof", async () => {
    verifyOtp.mockResolvedValueOnce(ACCEPTED).mockResolvedValueOnce(EXPIRED);

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, oldProof: proof(), error: INVALID_NEW });
    expect(revokeLoginPass).toHaveBeenCalledExactlyOnceWith({ email: OLD });
    expect(reportAppRefusal).not.toHaveBeenCalled();
  });

  it("asks for new codes, and says so to the database, when the new address's code is refused", async () => {
    verifyOtp.mockResolvedValueOnce(ACCEPTED).mockResolvedValueOnce(REFUSED);

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(revokeLoginPass).toHaveBeenCalledExactlyOnceWith({ email: OLD });
    expect(reportAppRefusal).toHaveBeenCalledExactlyOnceWith({ email: OLD });
  });

  it.each([
    ["the address it has now, when it moved", NEW, [OLD, NEW]],
    ["one address only, when it has not moved", OLD, [OLD]],
    ["one address only, when signed out meanwhile", null, [OLD]],
  ])(
    "reports a refusal for the signed-in account: %s",
    async (_name, now, reported) => {
      verifyOtp.mockResolvedValue(REFUSED);
      // The account's address, read once the first report is done.
      reportAppRefusal.mockImplementationOnce(async () => {
        getUser.mockResolvedValue(
          userIs(now ? { id: USER.id, email: now } : null),
        );
      });

      await confirmEmailCodes(AT_CODES, codes("111111", "222222"));

      expect(reportAppRefusal.mock.calls).toEqual(
        reported.map(email => [{ email }]),
      );
    },
  );

  // Nothing will use the pass, which would otherwise stay alive its 60 seconds.
  it("kills the pass a code accepted without a session did not use", async () => {
    verifyOtp.mockResolvedValue(ACCEPTED);

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(revokeLoginPass).toHaveBeenCalledExactlyOnceWith({ email: OLD });
  });

  it("logs that the account could not be read again after a refusal", async () => {
    verifyOtp.mockResolvedValue(REFUSED);
    reportAppRefusal.mockImplementationOnce(async () => {
      getUser.mockResolvedValue({
        ...userIs(null),
        error: { name: "AuthApiError", status: 500, message: `for ${OLD}` },
      });
    });

    await confirmEmailCodes(AT_CODES, codes("111111", "222222"));

    expect(reportAppRefusal).toHaveBeenCalledExactlyOnceWith({ email: OLD });
    expect(console.error).toHaveBeenCalledWith(
      "account: address not read again after a refusal",
      { name: "AuthApiError", status: 500 },
    );
  });

  it("starts over, and says so to the database, when the current address's code is refused", async () => {
    verifyOtp.mockResolvedValue(REFUSED);

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(reportAppRefusal).toHaveBeenCalledExactlyOnceWith({ email: OLD });
    expect(depositLoginPass).not.toHaveBeenCalled();
  });

  it.each(OUTAGES)(
    "blames no code when %s at the current address's",
    async (_name, error) => {
      verifyOtp.mockResolvedValue({ data: { session: null }, error });

      expect(
        await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
      ).toEqual({ ...AT_CODES, error: UNAVAILABLE });
      expect(reportAppRefusal).not.toHaveBeenCalled();
    },
  );

  it.each(OUTAGES)(
    "blames no code when %s at the new address's, and keeps the proof",
    async (_name, error) => {
      verifyOtp
        .mockResolvedValueOnce(ACCEPTED)
        .mockResolvedValueOnce({ data: { session: null }, error });

      expect(
        await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
      ).toEqual({ ...AT_CODES, oldProof: proof(), error: UNAVAILABLE });
      expect(revokeLoginPass).toHaveBeenCalledExactlyOnceWith({ email: OLD });
      expect(reportAppRefusal).not.toHaveBeenCalled();
    },
  );

  it("asks for new codes when the proof ended and no code replaces it", async () => {
    expect(
      await confirmEmailCodes(
        { ...AT_CODES, oldProof: "ended" },
        codes("", "222222"),
      ),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ["signed out", null],
    ["without a change under way", { ...USER, new_email: undefined }],
    ["changing to another address", { ...USER, new_email: "x@example.com" }],
  ])("uses no code when %s", async (_name, user) => {
    getUser.mockResolvedValue(userIs(user));

    expect(
      await confirmEmailCodes(AT_CODES, codes("111111", "222222")),
    ).toEqual({ ...AT_CODES, error: STALE });
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(depositLoginPass).not.toHaveBeenCalled();
  });
});
