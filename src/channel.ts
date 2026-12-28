import type { StoryDiorama } from "@winplaybox/style-rail-doc";
import config from "../channel.json";
import { trainBattleForDay, trainBattleMeta } from "./battles";
import { lookFor } from "./looks";
import { dateOfPost, SLOTS, START_DATE } from "./schedule";
import { narrationLines } from "./voice";

export interface PostMeta {
  title: string;
  description: string;
  tags: string[];
  caption: string;
  language: string;
  categoryId: string;
  madeForKids?: boolean;
}

export const CHANNEL = { ...config, startDate: START_DATE, slots: SLOTS };
export const meta: (n: number) => PostMeta = trainBattleMeta;

export function resolve(n: number): StoryDiorama {
  const props = trainBattleForDay(n);
  const style = lookFor(n, dateOfPost(n));
  return style ? { ...props, style } : props;
}

export const voice = (n: number) => narrationLines(resolve(n).scenes);
