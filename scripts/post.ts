import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MASTER_VIDEO } from "@winplaybox/video-core/core";
import { storyDioramaDuration, type StoryDiorama } from "@winplaybox/style-rail-doc";
import { CHANNEL, meta, resolve, voice } from "../src/channel";
import { qaMeta, qaVideo, type Probe } from "../src/qa";
import { dateOfPost, postNumber, slotOfPost, slotTimeISO } from "../src/schedule";
import { fitSeconds, qaVoice, VOICE } from "../src/voice";

export const postTag = (n: number) => `post-${String(n).padStart(3, "0")}`;
export const audioDir = (n: number) => `audio/${CHANNEL.id}/${postTag(n)}`;
export const mediaSeconds = (file: string): number => Number(execFileSync("ffprobe", [
  "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file,
], { encoding: "utf8" }).trim());

function meanDb(file: string): number {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
  return Number(/mean_volume: (-?[\d.]+) dB/.exec(r.stderr ?? "")?.[1] ?? -Infinity);
}

export function withSceneAudio(props: StoryDiorama, n: number, lengths: readonly number[]): StoryDiorama {
  return { ...props, scenes: props.scenes.map((scene, i) => ({
    ...scene,
    audio: `${audioDir(n)}/scene-${i + 1}.wav`,
    seconds: fitSeconds(scene.seconds, lengths[i]!, 0.4),
  })) };
}

export const browserArgs = () => process.env.REMOTION_CHROME ? [`--browser-executable=${process.env.REMOTION_CHROME}`] : [];
export const renderArgs = () => [
  "--crf=23", "--image-format=jpeg", "--pixel-format=yuv420p", "--overwrite", "--log=error",
  `--concurrency=${process.env.REMOTION_CONCURRENCY ?? "4"}`, ...browserArgs(),
];

function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
  const mode = process.env.PUBLISH_MODE || "dry";
  if (mode !== "dry" && mode !== "live") throw new Error(`PUBLISH_MODE=${mode}: expected dry or live`);
  const n = arg("n") ? Number(arg("n")) : postNumber(arg("date")!, Number(arg("slot") ?? 0));
  if (!Number.isInteger(n) || n < 1) throw new Error("pass --n N or --date YYYY-MM-DD --slot K");
  if (args.includes("--prepare-only") && mode !== "dry") throw new Error("--prepare-only is dry-only");
  const props = resolve(n);
  const postMeta = meta(n);
  const problems = qaMeta(postMeta);
  if (problems.length) throw new Error(problems.join("; "));
  const tag = postTag(n);
  const date = dateOfPost(n);
  const slot = slotOfPost(n);
  const publishAt = slotTimeISO(date, CHANNEL.slots[slot]!);
  fs.mkdirSync("output", { recursive: true });
  const narration = voice(n);
  const spec = `output/${tag}.narration.json`;
  const pubAudio = path.join("public", audioDir(n));
  fs.writeFileSync(spec, JSON.stringify(narration, null, 2));
  const clipPath = (file: string) => path.join(pubAudio, file);
  if (!narration.every(({ file }) => fs.existsSync(clipPath(file)))) {
    execFileSync(process.env.PYTHON || "python3", [
      "scripts/voice.py", "--spec", spec, "--out-dir", pubAudio, "--engines", VOICE.engines.join(","),
      "--kokoro-voice", VOICE.kokoro, "--kokoro-speed", String(VOICE.kokoroSpeed),
      "--gemini-voice", VOICE.gemini, "--gemini-style", VOICE.geminiStyle, "--edge-voice", VOICE.edge, `--edge-rate=${VOICE.edgeRate}`,
    ], { stdio: "inherit" });
  }
  const clips = narration.filter(({ file }) => fs.existsSync(clipPath(file))).map(({ file }) => ({
    file, seconds: mediaSeconds(clipPath(file)), meanDb: meanDb(clipPath(file)),
  }));
  const voiceProblems = qaVoice(narration, clips);
  if (voiceProblems.length) throw new Error(voiceProblems.join("; "));
  const lengths = clips.map(({ seconds }) => seconds);
  const timed = withSceneAudio(props, n, lengths);
  const propsFile = `output/${tag}.json`;
  fs.writeFileSync(propsFile, JSON.stringify(timed, null, 2));
  fs.writeFileSync(`output/${tag}.meta.json`, JSON.stringify({ ...postMeta, publishAt, channel: CHANNEL.id, n }, null, 2));
  if (args.includes("--prepare-only")) return;

  const video = `output/${tag}.mp4`;
  execFileSync("npx", ["remotion", "render", "src/index.tsx", CHANNEL.composition, video, `--props=${propsFile}`, ...renderArgs()], { stdio: "inherit" });
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", video], { encoding: "utf8" })) as Probe;
  const duration = storyDioramaDuration({
    ...timed, scenes: timed.scenes.map((scene, i) => ({ ...scene, seconds: fitSeconds(scene.seconds, lengths[i]!, 0.6) })),
  }) / MASTER_VIDEO.fps;
  const videoProblems = qaVideo(probe, { width: MASTER_VIDEO.width, height: MASTER_VIDEO.height, seconds: duration });
  if (!probe.streams.some((s) => s.codec_type === "audio" && s.codec_name === "aac") || !(meanDb(video) >= -60)) videoProblems.push("missing or silent AAC audio");
  if (videoProblems.length) throw new Error(videoProblems.join("; "));
  console.log(`✓ ${CHANNEL.id} #${n} ${date} slot ${slot} → ${publishAt} (${mode === "dry" ? "dry, not uploaded" : "QA passed"}): ${postMeta.title}`);
}

if (require.main === module) main();
