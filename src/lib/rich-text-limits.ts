/**
 * Hosted-board HTML bodies — job descriptions and company about — cap at
 * 25,000 characters. Kept separate from `rich-text-editor.tsx` so lazy
 * callers do not pull TipTap into their route chunk just for the constant.
 */
export const RICH_TEXT_MAX_CHARACTERS = 25_000;
