import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import versions from "../versions.json";
import { resolve } from "../src/channel";
import { postNumber, SLOTS, todayIST } from "../src/schedule";
import { dayResult, mergeDay, streak, SHADOW_DAYS, type DayResult, type PostCheck } from "../src/shadow";

const args = process.argv.slice(2);
const arg = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const today = todayIST();
const date = arg("date") ?? today;
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) throw new Error("--date must be today or earlier (IST)");
const out = path.resolve("output/shadow");
const outGolden = path.join(out, "golden");
fs.mkdirSync(out, { recursive: true });

function check(slot: number): PostCheck {
  const n = postNumber(date, slot);
  const started = Date.now();
  try {
    resolve(n);
    const env = { ...process.env, PUBLISH_MODE: "dry", GOLDEN_OUTPUT: outGolden, GOLDEN_REAL_VOICE: "1" };
    execFileSync("npx", ["tsx", "scripts/post.ts", "--n", String(n), "--prepare-only"], { stdio: "inherit", env });
    execFileSync("./scripts/golden.sh", [String(n)], { stdio: "inherit", env });
    const [result] = JSON.parse(fs.readFileSync(path.join(outGolden, "results.json"), "utf8")) as { meanSsim: number; minSsim: number }[];
    if (!result) throw new Error("no golden report");
    const differs = Date.now() - started >= 20 * 60_000 ? ["render exceeded half the 40-minute job budget"] : [];
    return { n, slot, pass: !differs.length, differs, ssim: [result.meanSsim, result.minSsim] };
  } catch (error) {
    return { n, slot, pass: false, differs: [error instanceof Error ? error.message.split("\n")[0]! : String(error)], ssim: [] };
  }
}

const posts = SLOTS.map((_slot, i) => check(i));
const day = dayResult(date, today, versions["remotion-live"], posts);
fs.writeFileSync(path.join(out, "day.json"), JSON.stringify(day, null, 2));
const historyFile = arg("history");
const prior = historyFile && fs.existsSync(historyFile) ? JSON.parse(fs.readFileSync(historyFile, "utf8")) as Record<string, DayResult> : {};
const history = mergeDay(prior, day);
if (historyFile) fs.writeFileSync(historyFile, JSON.stringify(history, null, 2));
const summary = `${day.pass ? "✓" : "✗"} shadow ${date}: streak ${streak(history, date)}/${SHADOW_DAYS}\n${posts.map((p) => `  #${p.n} slot ${p.slot}: ${p.pass ? "passed" : p.differs.join(", ")}`).join("\n")}`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
if (!day.pass) process.exitCode = 1;
