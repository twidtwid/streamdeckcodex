import { expect, it, vi } from "vitest";
// @ts-expect-error This is a plain Node build module.
import { signNativeHelper } from "../scripts/lib/sign-native.mjs";

it("leaves unsigned builds alone and signs with a stable identifier when requested", () => {
  const run = vi.fn();
  signNativeHelper("/example/helper", "", run);
  expect(run).not.toHaveBeenCalled();
  signNativeHelper("/example/helper", "Example Code Signer", run);
  expect(run.mock.calls[0]?.[1]).toEqual([
    "--force",
    "--sign",
    "Example Code Signer",
    "--identifier",
    "com.todd.streamdeckcodex.codex-ui-control",
    "/example/helper",
  ]);
  expect(run.mock.calls[1]?.[1]).toEqual([
    "--verify",
    "--strict",
    "/example/helper",
  ]);
});
it("fails the build if signing fails", () => {
  expect(() =>
    signNativeHelper("/example/helper", "unavailable", () => {
      throw Error("signing failed");
    }),
  ).toThrow("signing failed");
});
