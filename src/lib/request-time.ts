import "server-only";
import { cache } from "react";

/**
 * One server timestamp per request, shared by every component that renders
 * timers, so they all agree. Client timers continue from it (see Elapsed).
 */
export const getRequestTime = cache((): number => Date.now());
