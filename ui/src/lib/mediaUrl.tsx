import { createContext, use } from "react";

/** Turns a stored picture's name into a URL the window can load. */
export type MediaUrl = (name: string) => string;

export const MediaUrlContext = createContext<MediaUrl>(() => "");

export function useMediaUrl(): MediaUrl {
  return use(MediaUrlContext);
}
