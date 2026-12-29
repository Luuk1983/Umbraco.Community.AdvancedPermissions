import { describe, expect, it } from 'vitest';
import { asksForPublish, needsPublish } from './new-page-publish.js';

const PUBLISH = 'Umb.Document.Publish';
const UPDATE = 'Umb.Document.Update';

describe('asksForPublish', () => {
  it('is true as soon as Publish is among the permissions, so that other checks cost no request', () => {
    expect(asksForPublish({ allOf: [UPDATE, PUBLISH] })).toBe(true);
    expect(asksForPublish({ oneOf: [UPDATE, PUBLISH] })).toBe(true);
    expect(asksForPublish({ allOf: [UPDATE] })).toBe(false);
    expect(asksForPublish({})).toBe(false);
  });
});

describe('needsPublish', () => {
  it('is true when there is no way around Publish', () => {
    expect(needsPublish({ allOf: [UPDATE, PUBLISH] })).toBe(true);
    expect(needsPublish({ oneOf: [PUBLISH] })).toBe(true);
  });

  it('is false when another permission will do', () => {
    expect(needsPublish({ oneOf: [UPDATE, PUBLISH] })).toBe(false);
    expect(needsPublish({ allOf: [UPDATE] })).toBe(false);
    expect(needsPublish({})).toBe(false);
  });
});
