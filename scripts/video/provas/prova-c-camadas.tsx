// PROVA C — dirigida à mão sobre componentes genéricos (camadas): não é geração autônoma.
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { COLORS, SAFE, Shot } from '../lib/vorix/recipes';
import { ArtesEmRitmo } from '../lib/vorix/families/camadas';
import { KineticLines, fitLines } from '../lib/vorix/layout';
export const DURATION_IN_FRAMES = 150;
const w = SAFE.buttonsX - SAFE.left - 12;
const Fim: React.FC = () => { const f = fitLines('E o seu?', { width: w, max: 170, lines: 1 }); return <KineticLines lines={f.lines} times={[3.66]} box={{ x: SAFE.left + 6, y: 1330, w, h: 0 }} size={f.size} entry='mask' />; };
export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.ink }}><Shot start={0} end={5}>
    <ArtesEmRitmo base='base.png' arts={[{"src":"e042.png","box":{"left":447,"top":447,"width":578,"height":301}},{"src":"e039.png","box":{"left":473,"top":531,"width":549,"height":207}},{"src":"e035.png","box":{"left":470,"top":372,"width":578,"height":451}},{"src":"e045.png","box":{"left":534,"top":430,"width":420,"height":444}},{"src":"e033.png","box":{"left":461,"top":438,"width":536,"height":346}},{"src":"e044.png","box":{"left":446,"top":510,"width":550,"height":215}},{"src":"e040.png","box":{"left":457,"top":532,"width":578,"height":195}}]} cuts={[0,1.436,1.704,1.971,2.239,2.507,2.775]} emptyAt={3.043} drawFirst={{ at: -0.8, dur: 1.5 }}
      keys={[{ t: 0, x: 0.585, y: 0.335, zoom: 4.6 }, { t: 0.82, x: 0.6, y: 0.3, zoom: 4.2 }, { t: 1.08, x: 0.5, y: 0.335, zoom: 1.5 }, { t: 3.043, x: 0.5, y: 0.335, zoom: 1.42 }, { t: 5, x: 0.5, y: 0.34, zoom: 1.72 }]} />
    <Fim />
  </Shot></AbsoluteFill>
);
