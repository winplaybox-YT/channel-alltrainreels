import { fitSeconds, narrationLines, qaVoice, VOICE } from "../src/voice";

test("retains the Hindi profile and legacy scene filenames", () => {
  expect(VOICE).toMatchObject({ engines: ["kokoro", "gemini", "edge"], kokoro: "hm_psi", kokoroSpeed: 1.05, gemini: "Puck", edge: "hi-IN-MadhurNeural", edgeRate: "+5%" });
  expect(narrationLines([{ narration: "वंदे भारत" }])).toEqual([{ file: "scene-1.wav", text: "वंदे भारत" }]);
  expect(narrationLines([])).toEqual([]);
});

test("requires audible narration clips and does not shorten scenes", () => {
  const lines = narrationLines([{ narration: "वंदे भारत" }]);
  expect(qaVoice(lines, [{ file: "scene-1.wav", seconds: 5.6, meanDb: -20 }])).toEqual([]);
  expect(qaVoice(lines, [])).toEqual(["voice scene-1.wav: no clip"]);
  expect(qaVoice(lines, [{ file: "scene-1.wav", seconds: 0.1, meanDb: -20 }])).toEqual(["voice scene-1.wav: clip is too short"]);
  expect(qaVoice(lines, [{ file: "scene-1.wav", seconds: 5.6, meanDb: -91 }])).toEqual(["voice scene-1.wav: clip is silent"]);
  expect(fitSeconds(5.5, 1, 0.4)).toBe(5.5);
  expect(fitSeconds(5.5, 5.64, 0.4)).toBe(6);
  expect(fitSeconds(6, 5.64, 0.6)).toBe(6.2);
});
