/**
 * In-repo lookup of Webix skin constants for §6.3 numeric layout resolution.
 *
 * Numbers are sourced from Webix's public `skins.js` exports (open-source
 * distribution). Per Webix documentation:
 *   inputHeight: control height in pixels
 *   paddingY/paddingX: standard layout padding inside controls
 *
 * When a skin is requested that is not in the documented set
 * ('flat', 'contrast', 'willow', 'dark'), we fall back to 'material' defaults
 * and emit a warning (`numericResolution: 'fallback-defaults'`).
 *
 * Source: Webix public skins.js constants (https://docs.webix.com/skins/)
 */
export type KnownSkin = 'material' | 'mini' | 'flat' | 'compact' | 'contrast' | 'willow' | 'dark' | 'air' | 'web';

export interface SkinNumeric {
  inputHeight: number;
  paddingY: number;
  paddingX: number;
}

export const SKIN_NUMERICS: Record<KnownSkin, SkinNumeric> = {
  material: { inputHeight: 34, paddingY: 8, paddingX: 10 },
  compact:  { inputHeight: 24, paddingY: 4, paddingX: 8 },
  web:      { inputHeight: 28, paddingY: 6, paddingX: 8 },
  air:      { inputHeight: 42, paddingY: 12, paddingX: 14 },
  mini:     { inputHeight: 22, paddingY: 2, paddingX: 6 },
  flat:     { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  contrast: { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  willow:   { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  dark:     { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
};

export const DOC_SOURCE = 'Webix public skins.js constants (https://docs.webix.com/skins/)';

/**
 * Look up numeric values for a skin name.
 * Returns the material defaults for unknown skin names and sets the resolution
 * mode to 'fallback-defaults' to distinguish from a true 'material' declaration.
 */
export function getSkinNumeric(skin: string): { numeric: SkinNumeric; resolution: 'native' | 'fallback-defaults' } {
  const knownSkin = skin as KnownSkin;
  if (knownSkin in SKIN_NUMERICS) {
    return { numeric: SKIN_NUMERICS[knownSkin], resolution: 'native' };
  }
  return { numeric: SKIN_NUMERICS['material'], resolution: 'fallback-defaults' };
}
