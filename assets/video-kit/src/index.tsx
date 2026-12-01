// Raiz do kit de composição programática: registra a composição escrita pela IA em ./video/Video.tsx (executa só no contêiner isolado).
import React from "react";
import { Composition, registerRoot } from "remotion";
import { Video, DURATION_IN_FRAMES } from "./video/Video";
import { FontsLoader } from "./lib/vorix/fonts";

const Root: React.FC = () => (
  <Composition id="Video" component={() => (<><FontsLoader /><Video /></>)} durationInFrames={DURATION_IN_FRAMES} fps={30} width={1080} height={1920} />
);
registerRoot(Root);
