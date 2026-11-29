import { UPos } from '../core/upos';
import type { SpaceObject } from './Body';

/**
 * Empty space: the place the eye looks at in an empty universe (src/app/App.ts: emptyUniverse), where nothing has a mass to make
 * things by. Its card offers Add, and what is made is made from nothing there, at rest (App.add). It is no body: nothing pulls,
 * nothing is drawn, nothing is simulated; it stands where the camera looks when Create is tapped.
 */
export class EmptySpace implements SpaceObject {
  readonly key = 'empty-space';
  readonly name = 'Empty space';
  readonly kind = 'place';
  readonly upos = new UPos();
  readonly radius = 0;
  readonly parentObject = null;

  info(): [string, string][] {
    return [['What', 'Empty space: nothing here has a mass. A star, a planet or a black hole can be made from nothing']];
  }
}
