import { Composition } from "remotion";
import { Demo } from "./Demo";
import { FPS, timeline } from "./timeline";

export const Root = () => (
  <>
    <Composition id="DemoLight" component={Demo} defaultProps={{ theme: "light" as const }} width={1920} height={1080} fps={FPS} durationInFrames={timeline("light").TOTAL} />
    <Composition id="DemoDark" component={Demo} defaultProps={{ theme: "dark" as const }} width={1920} height={1080} fps={FPS} durationInFrames={timeline("dark").TOTAL} />
  </>
);
