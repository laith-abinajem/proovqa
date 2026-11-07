// Text compared as a person reads it: the same letters however they are encoded, any spacing, any case.
export const plainWords = (s: string): string => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
