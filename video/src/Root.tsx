import { Composition, staticFile } from "remotion";
import { videos } from "../videos/index.ts";
import { FPS } from "./brand.ts";
import { FORMATS } from "./format.ts";
import type { VideoSpec } from "./spec.ts";
import type { Takes } from "./take.ts";
import { layout } from "./timeline.ts";
import { Video, type VideoProps } from "./Video.tsx";

const size = ({ format = "portrait" }: VideoSpec) => ({ width: FORMATS[format].width, height: FORMATS[format].height });

export const Root: React.FC = () => videos.map((spec) => (
  <Composition key={spec.id} id={spec.id} component={Video} fps={FPS} {...size(spec)}
    durationInFrames={layout(spec).total} defaultProps={{ spec, takes: {} } as VideoProps}
    calculateMetadata={async () => {
      const takes: Takes = {};
      for (const screen of spec.shots ? (["panel", "page"] as const) : []) {
        const response = await fetch(staticFile(`takes/${spec.take}/${screen}/take.json`));
        if (!response.ok) throw new Error(`No recording yet: npm run record -- ${spec.take}`);
        takes[screen] = await response.json();
      }
      return { props: { spec, takes } };
    }} />
));
