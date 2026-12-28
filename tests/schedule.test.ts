import { dateOfPost, dueSlots, postNumber, slotTimeISO } from "../src/schedule";
import { qaVideo } from "../src/qa";

test("allocates one post per day from the pinned start date", () => {
  expect(dateOfPost(1)).toBe("2026-11-18");
  expect(postNumber("2026-12-01")).toBe(14);
  expect(slotTimeISO("2026-11-18")).toBe("2026-11-18T13:15:00.000Z");
  expect(() => postNumber("2026-11-17")).toThrow("before startDate");
  expect(() => postNumber("2026-11-18", 1)).toThrow("slot 1 out of range");
});

test("dry scheduling finds the 13:15 UTC slot in its hour", () => {
  expect(dueSlots(Date.parse("2026-11-18T13:00:00Z"), 1, 0)).toEqual([
    { n: 1, date: "2026-11-18", slot: 0, publishAt: "2026-11-18T13:15:00.000Z" },
  ]);
  expect(dueSlots(Date.parse("2026-11-18T14:00:00Z"), 1, 0)).toEqual([]);
});

test("video QA catches wrong size, codec and length", () => {
  const probe = (w: number, codec: string, d: string) => ({ streams: [{ codec_type: "video", codec_name: codec, width: w, height: 1920 }], format: { duration: d } });
  expect(qaVideo(probe(1080, "h264", "20.0"), { width: 1080, height: 1920, seconds: 20 })).toEqual([]);
  expect(qaVideo(probe(720, "hevc", "25"), { width: 1080, height: 1920, seconds: 20 })).toEqual(["video codec hevc (want h264)", "size 720x1920 (want 1080x1920)", "duration 25s (want 20.00s)"]);
});
