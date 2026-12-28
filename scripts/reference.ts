import { execFileSync } from "node:child_process";
import path from "node:path";

export function reference(legacy: string, numbers: readonly number[]) {
  return execFileSync(path.resolve("node_modules/.bin/tsx"), ["-e", `
    const { CHANNELS, dateOfPost, postNumber, slotTimeISO } = require("./channels/channels");
    const id = "alltrainreels", c = CHANNELS[id];
    const rows = ${JSON.stringify(numbers)}.map(n => {
      const date = dateOfPost(id, n);
      const schedule = { n, date, postNumber: postNumber(id, date, 0), publishAt: slotTimeISO(date, c.slots[0]) };
      try {
        const meta = c.meta(n), props = c.resolve(n);
        return { ...schedule, meta, props, voice: props.scenes.map((s, i) => ({ file: "scene-" + (i + 1) + ".wav", text: s.narration })) };
      } catch (e) {
        return { ...schedule, error: e.message };
      }
    });
    process.stdout.write(JSON.stringify(rows));
  `], {
    cwd: legacy, encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, START_ALLTRAINREELS: "", REPO_VARS: "{}" },
  });
}

if (require.main === module) {
  const [, , legacy, ...values] = process.argv;
  if (!legacy) throw new Error("usage: scripts/reference.ts <pinned legacy snapshot> [post numbers]");
  const numbers = values.length ? values.map(Number) : Array.from({ length: 60 }, (_n, i) => i + 1);
  const rows = JSON.parse(reference(legacy, numbers)) as Record<string, unknown>[];
  process.stdout.write(JSON.stringify(rows.map(({ props: _props, voice: _voice, ...rest }) => rest), null, 2) + "\n");
}
