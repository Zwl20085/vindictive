import { describe, expect, it } from 'vitest';
import { checklistItems, checklistProgress, firstLine, nextStep, setChecklistItem } from './checklist';

// Same text as the Rust test in core/checklist.rs: both must agree.
const BODY =
  'Intro\n\n- [ ] one\n* [x] two\n  + [X] nested\n1. [ ] numbered\n2) [ ] paren\n- [ ]\n\n```\n- [ ] in code\n```\n~~~md\n- [ ] tilde code\n```\n- [ ] still code\n~~~\n- [] not an item\n-[ ] not an item\n- [ ]x not an item\n\t- [ ] tab indent\r\n- [ ] crlf\r\n';

describe('checklist', () => {
  it('finds the same items as the backend', () => {
    expect(checklistItems(BODY)).toEqual([false, true, true, false, false, false, false]);
    expect(checklistProgress(BODY)).toEqual({ done: 2, total: 7 });
  });

  it('is empty without items', () => {
    expect(checklistProgress('plain text\n- a list\n')).toEqual({ done: 0, total: 0 });
  });

  it('sets one item, changing one character (the mock backend uses it)', () => {
    for (let n = 1; n <= 7; n++) {
      const out = setChecklistItem(BODY, n, true);
      expect(out.length).toBe(BODY.length);
      expect([...out].filter((c, i) => c !== BODY[i]).length).toBeLessThanOrEqual(1);
      expect(checklistItems(out)[n - 1]).toBe(true);
    }
    expect(setChecklistItem(BODY, 3, true)).toBe(BODY);
    expect(() => setChecklistItem(BODY, 8, true)).toThrow('7 task-list');
  });
});

describe('next step and first line', () => {
  it('finds the first unticked item, 1-based', () => {
    expect(nextStep('- [x] one\n- [ ] two **bold**\n- [ ] three')).toEqual({ n: 2, done: false, text: 'two **bold**' });
    expect(nextStep('- [x] one')).toBeUndefined();
    expect(nextStep('no list')).toBeUndefined();
  });
  it('reads the first prose line of the notes', () => {
    expect(firstLine('## Heading\n\n- [ ] item\nSubmit through the **EDAS** [portal](https://x).\nmore')).toBe('Submit through the EDAS portal.');
    expect(firstLine('- [ ] only items')).toBe('');
  });
});
