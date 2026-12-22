import { backgroundsWith } from '../kit/backgrounds.ts';

export { BACKGROUNDS } from '../kit/backgrounds.ts';

/** The player's own photo is kept under this game's key, since the games share one address. */
export const { customPhoto, forgetPhoto, keepPhoto, applyBackground } = backgroundsWith('sv:v1:background');
