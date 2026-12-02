import { expect, test } from "bun:test";
import { alert, mail, mime } from "./alert";

const decode = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\r\n/g, "")), (c) => c.charCodeAt(0)));

test("an email's subject is encoded, so names can't break its headers", () => {
  const raw = mime("r@example.com", "Chí\r\nBcc: x@example.com", "Hello é", 0, "id1");
  const [head, body] = raw.split("\r\n\r\n");
  expect(head).not.toContain("Bcc");
  expect(decode(head.match(/B\?(.*)\?=/)![1])).toBe("Chí Bcc: x@example.com");
  expect(head).toContain("Message-ID: <id1@kjmebible.com>");
  expect(decode(body)).toBe("Hello é");
});

test("no alert without the binding and address; a failed send doesn't throw", async () => {
  expect(await alert({}, "s", "t")).toBe(false);
  mail.make = async () => ({});
  expect(await alert({ ALERT: { send: async () => { throw new Error("down"); } }, ALERT_TO: "r@example.com" }, "s", "t")).toBe(false);
  expect(await alert({ ALERT: { send: async () => {} }, ALERT_TO: "r@example.com" }, "s", "t")).toBe(true);
});
