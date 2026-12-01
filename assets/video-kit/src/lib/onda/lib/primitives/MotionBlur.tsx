// ALTERADO pela Vorix: @remotion/motion-blur não está disponível no ambiente isolado; renderiza os filhos sem desfoque de movimento.
import React from "react";
export type MotionBlurProps = { children?: React.ReactNode; [k: string]: unknown };
export type MotionTrailProps = MotionBlurProps;
export const MotionBlur: React.FC<MotionBlurProps> = ({ children }) => <>{children}</>;
export const MotionTrail: React.FC<MotionTrailProps> = ({ children }) => <>{children}</>;
export default MotionBlur;
