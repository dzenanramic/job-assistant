import type { Device } from "../src/take.ts";

/**
 * The smaller the page, the larger its text in the video. Width and height times the scale must be
 * whole numbers: otherwise the browser films nothing and reports no error.
 */
export const DEVICES: Record<Device, { width: number; height: number }> = {
  panel: { width: 384, height: 600 },
  /** The ad's tab in a desktop window, in its own window so that it can differ in size from the panel. */
  page: { width: 872, height: 640 },
};
/** The scale belongs to the browser, so both screens of a recording share it. */
export const SCALE = 2.5;
