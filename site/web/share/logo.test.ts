import { expect, test } from "bun:test";
import { COLORS, SHAPES } from "./logo";

test("the drawn logo is the same as the logo files", async () => {
  for (const [file, colors] of [["logo", COLORS.light], ["logo-dark", COLORS.dark], ["icon", COLORS.green]] as const) {
    const svg = await Bun.file(new URL(`../${file}.svg`, import.meta.url)).text();
    const of = (tag: string, name: string) => new RegExp(` ${name}="([^"]+)"`).exec(tag)?.[1];
    const drawn = SHAPES.map((s, i) => [s.d, colors[i], s.line, !!s.round]);
    const paths = [...svg.matchAll(/<path[^>]*>/g)].map(([t]) => [of(t, "d"), of(t, "stroke") ?? of(t, "fill"), of(t, "stroke") ? Number(of(t, "stroke-width")) : undefined, of(t, "stroke-linecap") === "round"]);
    expect(drawn).toEqual(paths as typeof drawn);
  }
});
