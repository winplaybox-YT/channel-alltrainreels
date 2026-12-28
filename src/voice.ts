export const VOICE = {
  engines: ["kokoro", "gemini", "edge"],
  kokoro: "hm_psi",
  kokoroSpeed: 1.05,
  gemini: "Puck",
  geminiStyle: "Say this in Hindi like an excited railway documentary host — curious, punchy, proud of Indian trains",
  edge: "hi-IN-MadhurNeural",
  edgeRate: "+5%",
} as const;

export interface VoiceLine { file: string; text: string }
export interface Clip { file: string; seconds: number; meanDb: number }

export const narrationLines = (scenes: readonly { narration: string }[]): VoiceLine[] =>
  scenes.map(({ narration }, i) => ({ file: `scene-${i + 1}.wav`, text: narration }));

export function qaVoice(lines: readonly VoiceLine[], clips: readonly Clip[]): string[] {
  const byFile = new Map(clips.map((clip) => [clip.file, clip]));
  return lines.flatMap(({ file }) => {
    const clip = byFile.get(file);
    if (!clip) return [`voice ${file}: no clip`];
    if (!(clip.seconds >= 0.3)) return [`voice ${file}: clip is too short`];
    if (!(clip.meanDb >= -50)) return [`voice ${file}: clip is silent`];
    return [];
  });
}

export const fitSeconds = (seconds: number, audioSeconds: number, padding: number): number =>
  Math.max(seconds, Math.round((audioSeconds + padding) * 10) / 10);
