/**
 * Network colours, by network id. Not player colours: networks are one
 * player's depot groups. Shared by the logistics map, the ground highlights
 * and the UI's network swatches, so a network looks the same everywhere.
 */
export const NETWORK_COLOURS = [
  0x3b8fd6, 0xe0782f, 0x9be04a, 0xb84fa6, 0xd6c13b, 0x2fb8b0, 0xc64545, 0x7d6cd6,
];

/** A network's colour; grey for "no network". */
export function networkColour(network: number): number {
  return network < 0 ? 0x8a8a8a : NETWORK_COLOURS[network % NETWORK_COLOURS.length]!;
}

/** The same colour as a CSS colour, for the UI. */
export function networkCss(network: number): string {
  return hexCss(networkColour(network));
}

/** A colour number as a CSS colour. */
export const hexCss = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;
