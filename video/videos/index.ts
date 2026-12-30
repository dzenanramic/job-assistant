import type { VideoSpec } from "../src/spec.ts";
import { comingSoon } from "./coming-soon.ts";
import { fit } from "./fit.ts";
import { proof } from "./proof.ts";
import { tailor } from "./tailor.ts";
import { letter } from "./letter.ts";
import { myJobs } from "./my-jobs.ts";
import { showcase } from "./showcase.ts";
import { whoChecksAi } from "./who-checks-ai.ts";

/** Every video that can be rendered, in posting order. */
export const videos: VideoSpec[] = [comingSoon, fit, proof, tailor, letter, myJobs, showcase, whoChecksAi];
