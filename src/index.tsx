import React from "react";
import { Composition, registerRoot } from "remotion";
import { MASTER_VIDEO } from "@winplaybox/video-core/core";
import { StoryDioramaComposition, StoryDioramaSchema, storyDioramaDuration, withNarrationDurations } from "@winplaybox/style-rail-doc";
import { CHANNEL, resolve } from "./channel";

const defaultProps = resolve(1);

const Root: React.FC = () => (
  <Composition
    id={CHANNEL.composition}
    component={StoryDioramaComposition}
    schema={StoryDioramaSchema}
    width={MASTER_VIDEO.width}
    height={MASTER_VIDEO.height}
    fps={MASTER_VIDEO.fps}
    durationInFrames={storyDioramaDuration(defaultProps)}
    defaultProps={defaultProps}
    calculateMetadata={async ({ props }) => {
      const timed = await withNarrationDurations(props);
      return { durationInFrames: storyDioramaDuration(timed), props: timed };
    }}
  />
);
registerRoot(Root);
