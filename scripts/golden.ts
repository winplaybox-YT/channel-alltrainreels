import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { StoryDiorama } from "@winplaybox/style-rail-doc";
import { CHANNEL, meta, resolve, voice, type PostMeta } from "../src/channel";
import { audioDir, mediaSeconds, postTag, renderArgs, withSceneAudio } from "./post";
import { reference } from "./reference";

type LegacyPost = { n: number; meta: PostMeta; props: StoryDiorama; voice: ReturnType<typeof voice> } | { n: number; error: string };
type Contract = { codec_name: string; width: number; height: number; pix_fmt: string; r_frame_rate: string };
type VideoProbe = Contract & { nb_frames: string; duration: string };

const capture = (bin: string, args: string[]) =>
  execFileSync(bin, args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
const run = (cwd: string, bin: string, args: string[]) =>
  execFileSync(bin, args, { cwd, stdio: "inherit" });
const remotion = (cwd: string, args: string[]) => run(cwd, path.join(cwd, "node_modules/.bin/remotion"), args);
const write = (file: string, data: unknown) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
const readProbe = (video: string): VideoProbe => {
  const probe = JSON.parse(capture("ffprobe", [
    "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames,duration", "-of", "json", video,
  ])) as { streams: VideoProbe[] };
  if (!probe.streams[0]) throw new Error(`no video in ${video}`);
  return probe.streams[0];
};
const contractOf = ({ codec_name, width, height, pix_fmt, r_frame_rate }: Contract) => ({ codec_name, width, height, pix_fmt, r_frame_rate });
const sameBytes = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const metadata = ({ title, description, tags, caption, madeForKids }: PostMeta) => ({ title, description, tags, caption, madeForKids });

function loudness(file: string): number | "-inf" {
  const stats = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const input = /"input_i"\s*:\s*"([^"]+)"/.exec(stats.stderr ?? "")?.[1];
  if (stats.status !== 0 || input === undefined || !/^(?:-inf|-?\d+(?:\.\d+)?)$/.test(input)) {
    throw new Error(`could not measure integrated loudness: ${file}\n${stats.stderr ?? stats.error ?? ""}`);
  }
  return input === "-inf" ? input : Number(input);
}

function compareFrames(before: string, after: string) {
  const stats = capture("ffmpeg", ["-v", "error", "-threads", "2", "-i", before, "-threads", "2", "-i", after,
    "-filter_complex_threads", "2", "-filter_complex", "ssim=stats_file=-", "-an", "-f", "null", "-"]);
  const frames = [...stats.matchAll(/All:([\d.]+)/g)].map((m) => Number(m[1]));
  if (!frames.length) throw new Error("ffmpeg returned no per-frame SSIM values");
  return { compared: frames.length, meanSsim: frames.reduce((sum, x) => sum + x, 0) / frames.length, minSsim: Math.min(...frames) };
}

function stageWavs(out: string, legacy: string, publicDir: string, n: number, lines: ReturnType<typeof voice>) {
  const real = process.env.GOLDEN_REAL_VOICE === "1";
  const silence = path.join(out, "silence.wav");
  if (!real && !fs.existsSync(silence)) capture("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "1", silence]);
  const dirs = [path.join(legacy, "public", audioDir(n)), path.join(publicDir, audioDir(n))];
  dirs.forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
  return lines.map(({ file }) => {
    const input = real ? path.resolve("public", audioDir(n), file) : silence;
    dirs.forEach((dir) => fs.copyFileSync(input, path.join(dir, file)));
    return mediaSeconds(input);
  });
}

function main() {
  const [, , legacy, out, ...values] = process.argv;
  if (!legacy || !out || !values.length || values.some((n) => !/^[1-9]\d*$/.test(n))) throw new Error("usage: scripts/golden.sh [post numbers]");
  const numbers = values.map(Number);
  const refs = JSON.parse(reference(legacy, numbers)) as LegacyPost[];
  const cwd = process.cwd();
  fs.rmSync(path.join(out, "results.json"), { force: true });
  const publicDir = path.join(out, "new-public");
  for (const dir of ["commons", "fonts", "sfx"]) fs.cpSync(path.join(cwd, "public", dir), path.join(publicDir, dir), { recursive: true });
  const cases = refs.map((old) => {
    const { n } = old;
    if ("error" in old) throw new Error(old.error);
    const ours = resolve(n), lines = voice(n);
    const lengths = stageWavs(out, legacy, publicDir, n, lines);
    const dir = path.join(out, postTag(n));
    fs.mkdirSync(dir, { recursive: true });
    const before = path.join(dir, "legacy.props.json"), after = path.join(dir, "channel.props.json");
    const oldTimed: StoryDiorama = { ...old.props, scenes: old.props.scenes.map((scene, i) => ({
      ...scene, audio: `${audioDir(n)}/scene-${i + 1}.wav`, seconds: Math.max(scene.seconds, Math.round((lengths[i]! + 0.4) * 10) / 10),
    })) };
    write(before, oldTimed);
    write(after, withSceneAudio(ours, n, lengths));
    write(path.join(dir, "legacy.meta.json"), old.meta);
    write(path.join(dir, "channel.meta.json"), meta(n));
    return { n, dir, before, after, metadataEqual: sameBytes(metadata(old.meta), metadata(meta(n))),
      propsEqual: sameBytes(old.props, ours), voiceEqual: sameBytes(old.voice, lines) };
  });
  const legacyBundle = path.join(out, "legacy-bundle"), ourBundle = path.join(out, "channel-bundle");
  remotion(legacy, ["bundle", "apps/studio/src/remotion/index.ts", "--out-dir", legacyBundle, "--log=error"]);
  remotion(cwd, ["bundle", "src/index.tsx", "--public-dir", publicDir, "--out-dir", ourBundle, "--log=error"]);

  const results: unknown[] = [];
  let passed = true;
  for (const c of cases) {
    const oldVideo = path.join(c.dir, "legacy.mp4"), newVideo = path.join(c.dir, "channel.mp4");
    const render = (dir: string, bundle: string, video: string, props: string) =>
      remotion(dir, ["render", bundle, CHANNEL.composition, video, `--props=${props}`, ...renderArgs()]);
    render(legacy, legacyBundle, oldVideo, c.before);
    render(cwd, ourBundle, newVideo, c.after);
    const oldProbe = readProbe(oldVideo), newProbe = readProbe(newVideo);
    const contract = contractOf(oldProbe);
    const contractEqual = sameBytes(contract, contractOf(newProbe));
    const legacyFrames = Number(oldProbe.nb_frames), channelFrames = Number(newProbe.nb_frames);
    const frameDelta = Math.abs(legacyFrames - channelFrames);
    const durationFrames = Math.abs(Number(oldProbe.duration) - Number(newProbe.duration)) * Number(contract.r_frame_rate.split("/")[0]) / Number(contract.r_frame_rate.split("/")[1]);
    const ssim = compareFrames(oldVideo, newVideo);
    const legacyLufs = loudness(oldVideo), channelLufs = loudness(newVideo);
    const loudnessPass = [legacyLufs, channelLufs].every((x) => typeof x === "number" && x >= -15 && x <= -13);
    const parity = contractEqual && frameDelta <= 1 && durationFrames <= 1 && ssim.compared === Math.min(legacyFrames, channelFrames)
      && ssim.meanSsim >= 0.98 && ssim.minSsim >= 0.95 && c.metadataEqual && c.propsEqual && c.voiceEqual;
    const report = { n: c.n, contract, contractEqual, legacyFrames, channelFrames, durationFrames, ...ssim, legacyLufs, channelLufs,
      loudnessPass, metadataEqual: c.metadataEqual, propsEqual: c.propsEqual, voiceEqual: c.voiceEqual, parity };
    results.push(report);
    write(path.join(out, "results.json"), results);
    console.log(`Golden #${c.n}: ${JSON.stringify(report)}`);
    passed &&= parity && loudnessPass;
  }
  if (!passed) process.exitCode = 1;
}

main();
