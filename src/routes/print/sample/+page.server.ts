import { SAMPLE_BRIEF } from '#lib/server/print/sample.ts';
import type { PageServerLoad } from './$types';

/** `/print/sample`: a made-up family's sheet, for the README picture and layout work. */
export const load: PageServerLoad = () => SAMPLE_BRIEF;
