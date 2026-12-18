import { describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { choiceDate, DUE_CHOICES, dueString, quickDue, timeOf } from './due-choices';
import { dueAtOf, dueOf, editFromTip, splitLines, splitPhrases, splitTags, tipWithEdit } from './edit';
import { dayKey } from './reldate';

const base: Tip = {
  id: 'a',
  path: 'a.md',
  sha: 's1',
  title: 'Call the lab',
  kind: 'task',
  priority: 'normal',
  status: 'open',
  stage: 'doing',
  due: '2026-09-22 10:00',
  due_at: '2026-09-22T10:00:00',
  tags: ['lab'],
  remind: ['-1h'],
  remind_at: ['2026-09-22T09:00:00'],
  links: ['https://example.org'],
  size: 'wide',
  order: 3,
  body: '- [ ] one',
};

describe('editFromTip', () => {
  it('is the full form as the task is now', () => {
    expect(editFromTip(base)).toEqual({
      title: 'Call the lab',
      kind: 'task',
      priority: 'normal',
      due: '2026-09-22 10:00',
      location: null,
      tags: ['lab'],
      remind: ['-1h'],
      repeat: null,
      links: ['https://example.org'],
      images: [],
      color: null,
      size: 'wide',
      highlight: [],
      body: '- [ ] one',
    });
  });

  it('keeps a bare date bare and copies lists', () => {
    const tip = { ...base, due: '2026-09-22', due_at: '2026-09-22T23:59:00' };
    const form = editFromTip(tip);
    expect(form.due).toBe('2026-09-22');
    form.tags.push('x');
    expect(tip.tags).toEqual(['lab']);
    expect(dueOf({})).toBeNull();
  });
});

describe('tipWithEdit', () => {
  it('applies only the fields in the patch, without touching the original', () => {
    const next = tipWithEdit(base, { due: '2026-09-25', priority: 'high' });
    expect(next).toMatchObject({ due: '2026-09-25', due_at: '2026-09-25T23:59:00', priority: 'high', title: 'Call the lab', order: 3, stage: 'doing' });
    expect(base.priority).toBe('normal');
  });

  it('clears and keeps', () => {
    const next = tipWithEdit(base, { due: null, links: [], title: '   ', color: '#123456', body: 'x', tags: [], kind: 'note', location: 'Lab', repeat: 'daily', remind: [], images: ['a.png'], highlight: ['w'] });
    expect(next.due_at).toBeUndefined();
    expect(next.links).toBeUndefined();
    expect(next.title).toBe('Call the lab');
    expect(next).toMatchObject({ color: '#123456', body: 'x', tags: [], kind: 'note', location: 'Lab', repeat: 'daily', images: ['a.png'], highlight: ['w'] });
    expect(dueAtOf('nonsense')).toBeUndefined();
  });
});

describe('splitters', () => {
  it('tags, lines and phrases', () => {
    expect(splitTags('#a, b，c  a')).toEqual(['a', 'b', 'c']);
    expect(splitLines(' x \n\n y ')).toEqual(['x', 'y']);
    expect(splitPhrases('Reviewer 2, reviewer 2 ,  ORCID')).toEqual(['Reviewer 2', 'ORCID']);
  });
});

describe('due quick choices', () => {
  const monday = new Date(2026, 8, 21, 11, 0);
  const saturday = new Date(2026, 8, 26, 11, 0);
  it('maps each choice to a day', () => {
    const keys = DUE_CHOICES.map((c) => choiceDate(c, monday)).map((d) => (d ? dayKey(d) : null));
    expect(keys).toEqual(['2026-09-21', '2026-09-22', '2026-09-26', '2026-09-28', null]);
    expect(dayKey(choiceDate('weekend', saturday) as Date)).toBe('2026-09-26');
    expect(dayKey(choiceDate('nextweek', new Date(2026, 8, 27)) as Date)).toBe('2026-09-28');
  });

  it('keeps the time the task had', () => {
    expect(quickDue('tomorrow', monday, '2026-09-10 09:30')).toBe('2026-09-22 09:30');
    expect(quickDue('today', monday, null)).toBe('2026-09-21');
    expect(quickDue('none', monday, '2026-09-10 09:30')).toBeNull();
    expect(timeOf('2026-09-10')).toBeNull();
    expect(dueString(null, '10:00')).toBeNull();
  });
});
