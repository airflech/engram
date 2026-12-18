import type { CSSProperties } from "react";
import type { Region } from "../../lib/bindings";

/** Place an element over a region of a picture. */
export const regionStyle = (r: Region): CSSProperties => ({
  left: `${r.x * 100}%`,
  top: `${r.y * 100}%`,
  width: `${r.width * 100}%`,
  height: `${r.height * 100}%`,
});
