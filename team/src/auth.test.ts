import { beforeEach, expect, test } from "bun:test";
import { identity, resetCerts, verify } from "./auth";

const TEAM = "kjme", AUD = "aud-tag", now = Date.parse("2026-12-01T10:00:00Z");
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
const certs = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as unknown as typeof fetch;

async function token(claims: Record<string, unknown>, key = pair.privateKey, kid = "k1") {
  const h = enc({ alg: "RS256", kid }), p = enc({ aud: [AUD], iss: `https://${TEAM}.cloudflareaccess.com`, exp: now / 1000 + 600, ...claims });
  const s = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`))).toString("base64url");
  return `${h}.${p}.${s}`;
}
beforeEach(resetCerts);

test("a token Access signed for this app is accepted", async () => {
  expect((await verify(await token({ email: "a@b.c" }), TEAM, AUD, now, certs))?.email).toBe("a@b.c");
});

test("wrong audience, issuer, expiry or signature are refused", async () => {
  expect(await verify(await token({ aud: ["other"] }), TEAM, AUD, now, certs)).toBeNull();
  expect(await verify(await token({ iss: "https://evil.cloudflareaccess.com" }), TEAM, AUD, now, certs)).toBeNull();
  expect(await verify(await token({ exp: now / 1000 - 1 }), TEAM, AUD, now, certs)).toBeNull();
  const other = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign"]);
  expect(await verify(await token({ email: "a@b.c" }, other.privateKey), TEAM, AUD, now, certs)).toBeNull();
  expect(await verify(await token({ email: "a@b.c" }, pair.privateKey, "nope"), TEAM, AUD, now, certs)).toBeNull();
  expect(await verify("not.a.token", TEAM, AUD, now, certs)).toBeNull();
});

test("people are their email, the Mac its service token", async () => {
  const env = { ACCESS_TEAM: TEAM, ACCESS_AUD: AUD };
  const req = async (claims: Record<string, unknown>) => new Request("https://review.example.org/api/me", { headers: { "cf-access-jwt-assertion": await token(claims) } });
  expect(await identity(await req({ email: "Grace@Example.com" }), env, now, certs)).toEqual({ email: "grace@example.com" });
  expect(await identity(await req({ common_name: "abc.access" }), env, now, certs)).toEqual({ machine: "abc.access" });
  expect(await identity(new Request("https://review.example.org/api/me"), env, now, certs)).toBeNull();
  // With Access set up, the dev email does nothing, even on localhost.
  expect(await identity(new Request("http://localhost/api/me"), { ...env, DEV_EMAIL: "x@y.z" }, now, certs)).toBeNull();
});

test("a token signed with a newly rotated key is accepted once the keys are over a minute old", async () => {
  let keys = [jwk], fetches = 0;
  const rotating = (async () => { fetches++; return new Response(JSON.stringify({ keys })); }) as unknown as typeof fetch;
  expect(await verify(await token({ email: "a@b.c" }), TEAM, AUD, now, rotating)).not.toBeNull();
  const next = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  keys = [jwk, { ...(await crypto.subtle.exportKey("jwk", next.publicKey)), kid: "k2" }];
  const t2 = await token({ email: "a@b.c" }, next.privateKey, "k2");
  // Within a minute an unknown key doesn't refetch, so made-up key ids can't hammer Access.
  expect(await verify(t2, TEAM, AUD, now + 30_000, rotating)).toBeNull();
  expect(fetches).toBe(1);
  expect((await verify(t2, TEAM, AUD, now + 90_000, rotating))?.email).toBe("a@b.c");
  expect(fetches).toBe(2);
});
