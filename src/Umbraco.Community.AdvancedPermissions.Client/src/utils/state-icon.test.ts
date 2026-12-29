import { describe, expect, it } from 'vitest';
import { stateIcon } from './state-icon.js';

describe('stateIcon', () => {
  it('has a sign of its own for what does not apply, because a dash means that nothing is set', () => {
    expect(stateIcon('na')).toBe('N/A');
    expect(stateIcon('inherit')).toBe('—');
  });
});
