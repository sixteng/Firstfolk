/** What a console command gives back. */
export interface ConsoleResult {
  ok: boolean;
  /** Human-readable output; for queries, one JSON value per line. */
  text: string;
  /** For queries: the plain data, for agents driving the console from code. */
  value?: unknown;
}

/** Query results as text: a list prints one JSON item per line, anything else as one JSON line. */
export function formatValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    return value.length === 0 ? '(none)' : value.map((v) => JSON.stringify(v)).join('\n');
  return JSON.stringify(value);
}

export const ok = (text = '', value?: unknown): ConsoleResult => ({ ok: true, text, value });
export const fail = (error: unknown): ConsoleResult => ({
  ok: false,
  text: `error: ${error instanceof Error ? error.message : String(error)}`,
});
