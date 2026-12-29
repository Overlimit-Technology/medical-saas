declare module "heic-decode" {
  /** Devuelve los píxeles (RGBA) de la foto principal, ya girada. */
  export default function decode(input: { buffer: Uint8Array }): Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
}
