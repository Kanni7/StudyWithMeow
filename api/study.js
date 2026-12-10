// Vercel Function served at /api/study. The logic lives in server/study.js.
import {handle} from '../server/study.js';

export const GET = handle;
export const POST = handle;
