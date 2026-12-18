/** Smallest byte strings each format is recognised by. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
export const GIF = new TextEncoder().encode("GIF89a!");

export const pngFile = (name = "heart.png", bytes: Uint8Array = PNG) =>
  new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "image/png" });
