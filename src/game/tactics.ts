import visibility from './mage-visibility.json' with { type: 'json' };
import layout from './tactical-layout.json' with { type: 'json' };
import type { Box } from './geometry.ts';
import type { MapId } from './maps.ts';
export interface CoverPart extends Box {
  coverId: string;
}
export interface SolidCover extends Box {
  id: string;
  platformId: string;
  asset: string;
  scale: number;
  flip: boolean;
  parts: CoverPart[];
}
export interface BushSprite {
  asset: string;
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  front: boolean;
}
export interface BushZone {
  id: string;
  platformId: string;
  variant: string;
  hiding: boolean;
  canopy: Box | null;
  zone: Box;
  sprites: BushSprite[];
  tint: number;
}
export interface TacticalLayout {
  bushes: BushZone[];
  covers: SolidCover[];
}
export const TACTICAL_LAYOUTS = layout.maps as Record<MapId, TacticalLayout>;
export const tacticsFor = (id: MapId) => TACTICAL_LAYOUTS[id];
export const coverPartsFor = (id: MapId): CoverPart[] =>
  tacticsFor(id).covers.flatMap((c) => c.parts);
export interface SpriteEnvelope {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export const MAGE_VISIBILITY = visibility;
// Fixed all-animation art bounds include the head, staff, hurt/death poses and
// mirrored casts. No frame-sized mask or physics-body-only fading is used.
export function concealmentFor(
  body: Box,
  bushes: readonly BushZone[],
  envelope: SpriteEnvelope = visibility.maximum,
  inactive = false,
) {
  if (!inactive && body.width > 0 && body.height > 0)
    for (const bush of bushes) {
      if (!bush.hiding || !bush.canopy) continue;
      const z = bush.zone,
        c = bush.canopy,
        x = body.x + body.width / 2,
        feet = body.y + body.height;
      const deeplyInside =
        body.x >= z.x &&
        body.x + body.width <= z.x + z.width &&
        feet >= z.y &&
        feet <= z.y + z.height + 0.001;
      // Arcade floor contacts can differ by a floating-point fraction of a pixel.
      const epsilon = 0.001;
      const allArtCovered =
        x + envelope.left >= c.x + 2 - epsilon &&
        x + envelope.right <= c.x + c.width - 2 + epsilon &&
        feet + envelope.top >= c.y + 2 - epsilon &&
        feet + envelope.bottom <= c.y + c.height + epsilon;
      if (deeplyInside && allArtCovered)
        return { concealed: true, zoneId: bush.id, coverage: 1, alpha: 0 };
    }
  return { concealed: false, zoneId: '', coverage: 0, alpha: 1 };
}
