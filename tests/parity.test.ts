import golden from "./golden/posts.json";
import { meta, resolve } from "../src/channel";
import { dateOfPost, postNumber, slotTimeISO } from "../src/schedule";

describe("alltrainreels against Winplaybox/Remotion at the pinned SHA", () => {
  it.each(golden)("post $n", (p) => {
    const date = dateOfPost(p.n);
    expect(date).toBe(p.date);
    expect(postNumber(date)).toBe(p.postNumber);
    expect(slotTimeISO(date)).toBe(p.publishAt);
    expect(slotTimeISO(p.n)).toBe(p.publishAt);
    if ("error" in p) {
      expect(() => meta(p.n)).toThrow(p.error);
      expect(() => resolve(p.n)).toThrow(p.error);
    } else {
      expect(JSON.stringify(meta(p.n))).toBe(JSON.stringify(p.meta));
    }
  });
});
