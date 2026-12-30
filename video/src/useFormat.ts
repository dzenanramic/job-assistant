import { useVideoConfig } from "remotion";
import { FORMATS, type Format } from "./format.ts";

/** The format of the composition being drawn, told apart by its shape. */
export function useFormat(): Format {
  const { width, height } = useVideoConfig();
  return width > height ? FORMATS.landscape : FORMATS.portrait;
}
