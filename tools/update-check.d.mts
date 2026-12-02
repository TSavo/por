export interface NewerRelease { version: string; notes: string[]; url: string }
export function isNewer(candidate: string, current: string): boolean;
export function newerRelease(releases: unknown, current: string): NewerRelease | undefined;
export function notesSummary(body: unknown, lines?: number): string[];
