import { describe, expect, it } from "vitest";
import { parseClaudeResetMetadata } from "../src/lib/providers/claude-reset-status.js";
const account = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const now = 1000000000;
const desktop = { lastKnownAccountUuid: account };
const cli = (patch = {}, owner = account) => ({
  oauthAccount: { accountUuid: owner },
  unusedLimitResetStatusCache: {
    accountUuid: account,
    holdsUnusedReset: true,
    checkedAt: now - 1000,
    validUntil: now + 1000,
    ...patch,
  },
});
describe("Claude passive reset availability", () => {
  it("accepts only a positive current account-matched hint without inventing counts", () => {
    expect(parseClaudeResetMetadata(desktop, cli(), now)).toEqual({
      accountId: account,
      hint: {
        accountId: account,
        checkedAt: now - 1000,
        validUntil: now + 1000,
      },
    });
  });
  it.each([
    { holdsUnusedReset: false },
    { holdsUnusedReset: "true" },
    { accountUuid: other },
    { checkedAt: now + 1 },
    { validUntil: now },
    { validUntil: now - 1 },
    { checkedAt: NaN },
    { validUntil: Infinity },
    { validUntil: now + 8 * 86400000 },
    { checkedAt: 0 },
  ])("rejects unavailable or untrusted hint %j", (patch) => {
    expect(parseClaudeResetMetadata(desktop, cli(patch), now)).toEqual({
      accountId: account,
    });
  });
  it("rejects another CLI account and absent or malformed Desktop identity", () => {
    expect(
      parseClaudeResetMetadata(desktop, cli({}, other), now).hint,
    ).toBeUndefined();
    expect(parseClaudeResetMetadata({}, cli(), now)).toEqual({});
    expect(
      parseClaudeResetMetadata(
        { lastKnownAccountUuid: "not-an-account" },
        cli(),
        now,
      ),
    ).toEqual({});
    expect(parseClaudeResetMetadata(desktop, null, now)).toEqual({
      accountId: account,
    });
  });
});
