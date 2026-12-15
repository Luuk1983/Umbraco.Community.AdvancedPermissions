import { describe, expect, it } from 'vitest';
import { describeError } from './describe-error.js';

describe('describeError', () => {
  it('shows the reason a refused request carries, not "[object Object]"', () => {
    // The API client throws the parsed ProblemDetails body. The server's 403 for a user group the
    // user may not change explains why in `detail`; that is what the editor must show.
    const problem = { title: 'Not allowed', detail: 'You may not change the permissions of user group \'editor\'.', status: 403 };

    expect(describeError(problem)).toBe('You may not change the permissions of user group \'editor\'.');
  });

  it('falls back to the title when a problem has no detail', () => {
    expect(describeError({ title: 'Not allowed', status: 403 })).toBe('Not allowed');
  });

  it('uses the message of an Error', () => {
    expect(describeError(new Error('Network down'))).toBe('Network down');
  });

  it('keeps a plain string as it is', () => {
    expect(describeError('Something broke')).toBe('Something broke');
  });

  it('describes anything else as text rather than throwing', () => {
    expect(describeError(undefined)).toBe('undefined');
    expect(describeError({})).toBe('Unknown error');
  });
});
