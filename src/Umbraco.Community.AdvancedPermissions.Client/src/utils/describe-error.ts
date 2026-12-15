/**
 * Turns whatever a failed request threw into text an editor can read.
 *
 * The generated API client throws the parsed response body, which for this package's endpoints is a
 * ProblemDetails object. `String(err)` turns that into "[object Object]", hiding the reason the server
 * gave — for example why a save to another user group was refused.
 *
 * @param err The thrown value.
 * @returns The problem's detail or title, an Error's message, a string as-is, or a generic fallback.
 */
export function describeError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (err !== null && typeof err === 'object') {
    const problem = err as { detail?: unknown; title?: unknown };
    if (typeof problem.detail === 'string' && problem.detail) return problem.detail;
    if (typeof problem.title === 'string' && problem.title) return problem.title;
    return 'Unknown error';
  }
  return String(err);
}
