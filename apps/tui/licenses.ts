import * as fs from "node:fs";
import * as path from "node:path";

/** Reads `pnpm licenses list --json` and prints the license text of every package in it. */
const byLicense = (await Bun.stdin.json()) as Record<
  string,
  ReadonlyArray<{ readonly name: string; readonly versions: string[]; readonly paths: string[] }>
>;
for (const [license, packages] of Object.entries(byLicense)) {
  for (const { name, versions, paths } of packages) {
    const folder = paths.find((candidate) => candidate && fs.existsSync(candidate));
    const files = folder
      ? fs.readdirSync(folder).filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
      : [];
    const texts = files
      .map((file) => path.join(folder!, file))
      .filter((file) => fs.statSync(file).isFile())
      .map((file) => fs.readFileSync(file, "utf8").trim());
    console.log(`${"=".repeat(78)}\n${name} ${versions.join(", ")} (${license})\n`);
    if (texts.length > 0) console.log(`${texts.join("\n\n")}\n`);
  }
}
