import { expect, test } from "bun:test";
import { subscriptionEnv } from "./judge.js";

test("the judge's environment drops the API key so calls go on the subscription", () => {
  const env = subscriptionEnv({ ANTHROPIC_API_KEY: "k", PATH: "/bin", HOME: undefined });
  expect(env).toEqual({ PATH: "/bin" });
});
