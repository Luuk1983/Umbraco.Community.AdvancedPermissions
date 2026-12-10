import { describe, expect, it } from 'vitest';
import { CREATE_BLUEPRINT_VERB, blueprintAccessNote, lacksBlueprintAccess } from './blueprint-access.js';

describe('blueprintAccessNote', () => {
  it('warns when Create Document Blueprint is allowed but there is no blueprint access', () => {
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, 'NoAccess')).toEqual({
      key: 'uap_startNodes_blueprintNoAccessAllowed',
      warning: true,
    });
  });

  it('adds an info note when the permission is denied and there is no blueprint access either', () => {
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, false, 'NoAccess')).toEqual({
      key: 'uap_startNodes_blueprintNoAccess',
      warning: false,
    });
  });

  it('confirms blueprint access through root access or blueprint start nodes', () => {
    const expected = { key: 'uap_startNodes_blueprintAccess', warning: false };
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, 'RootAccess')).toEqual(expected);
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, 'Restricted')).toEqual(expected);
  });

  it('says nothing for other verbs, the All Users group or an unknown subject', () => {
    expect(blueprintAccessNote('Umb.Document.Read', true, 'NoAccess')).toBeNull();
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, 'NotApplicable')).toBeNull();
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, null)).toBeNull();
    expect(blueprintAccessNote(CREATE_BLUEPRINT_VERB, true, undefined)).toBeNull();
  });
});

describe('lacksBlueprintAccess', () => {
  it('flags only an allowed Create Document Blueprint cell without blueprint access', () => {
    expect(lacksBlueprintAccess(CREATE_BLUEPRINT_VERB, true, 'NoAccess')).toBe(true);
    expect(lacksBlueprintAccess(CREATE_BLUEPRINT_VERB, false, 'NoAccess')).toBe(false);
    expect(lacksBlueprintAccess(CREATE_BLUEPRINT_VERB, true, 'Restricted')).toBe(false);
    expect(lacksBlueprintAccess('Umb.Document.Read', true, 'NoAccess')).toBe(false);
  });
});
