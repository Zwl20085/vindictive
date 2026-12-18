import { describe, expect, it } from 'vitest';
import { CAPTURE_HINT, captureChips, captureParts, describeCapture, parseCapture, parseCaptureLine, removeChip, resolveCaptureDate } from './capture-hint';
import vectors from './capture-vectors.json';

describe('describeCapture', () => {
  it('summarises the full syntax', () => {
    expect(describeCapture('Check coil temp #lab #thermal !high @tomorrow 09:30 ^"Lab 302"')).toBe(
      'Check coil temp · #lab #thermal · high · due tomorrow 09:30 · @ Lab 302',
    );
  });
  it('handles kind, absolute date and papers', () => {
    expect(describeCapture('>event Group meeting @2026-10-05 10:00')).toBe(
      'Group meeting · event · due 2026-10-05 10:00',
    );
    expect(describeCapture('https://arxiv.org/abs/2401.12345v2')).toBe('arXiv 2401.12345');
    expect(describeCapture('Read this 10.1109/TIE.2024.1234567')).toBe(
      'Read this · DOI 10.1109/TIE.2024.1234567',
    );
  });
  it('keeps unknown markers in the title', () => {
    expect(describeCapture('Ask about !budget @noon >thing')).toBe('Ask about !budget @noon >thing');
    expect(describeCapture('!low quick')).toBe('quick · low');
  });
  it('is empty for empty input', () => {
    expect(describeCapture('   ')).toBe('');
    expect(CAPTURE_HINT).toContain('#tag');
  });
});

describe('parseCapture', () => {
  const now = new Date(2026, 9, 14, 12, 0, 0); // Wed 14 Oct 2026

  it('reads every marker into form fields', () => {
    expect(parseCapture('Check coil temp #lab #thermal !high @tomorrow 9:30 ^"Lab 302" >deadline', now)).toEqual({
      title: 'Check coil temp',
      tags: ['lab', 'thermal'],
      priority: 'high',
      due: '2026-10-15 09:30',
      location: 'Lab 302',
      kind: 'deadline',
    });
  });
  it('resolves date words and absolute dates, with or without a time', () => {
    expect(parseCapture('a @today', now).due).toBe('2026-10-14');
    expect(parseCapture('a @tod', now).due).toBe('2026-10-14');
    expect(parseCapture('a @tmr', now).due).toBe('2026-10-15');
    expect(parseCapture('a @nextweek', now).due).toBe('2026-10-21');
    expect(parseCapture('a @2026/11/02 18:00', now).due).toBe('2026-11-02 18:00');
    expect(parseCapture('a @2026-11-02', now).due).toBe('2026-11-02');
  });
  it('keeps an impossible date, a stray time and unknown markers in the title', () => {
    expect(parseCapture('a @2026-02-30', now)).toEqual({ title: 'a @2026-02-30' });
    // 0.8: `at 09:30` is a plain-word time (passed at noon, so tomorrow); an impossible one stays.
    expect(parseCapture('call at 09:30', now)).toEqual({ title: 'call', due: '2026-10-15 09:30' });
    expect(parseCapture('call at 29:30', now)).toEqual({ title: 'call at 29:30' });
    expect(parseCapture('a @today 25:00', now)).toEqual({ title: 'a 25:00', due: '2026-10-14' });
    expect(parseCapture('Ask about !budget @noon >thing', now)).toEqual({ title: 'Ask about !budget @noon >thing' });
  });
  it('maps kind synonyms and low priority; full-width markers count', () => {
    expect(parseCapture('Group >meeting !l', now)).toEqual({ title: 'Group', kind: 'event', priority: 'low' });
    expect(parseCapture('x >paper', now).kind).toBe('reading');
    expect(parseCapture('x >due', now).kind).toBe('deadline');
    expect(parseCapture('Submit ＠2026-11-02 ！low ＃论文', now)).toEqual({ title: 'Submit', due: '2026-11-02', priority: 'low', tags: ['论文'] });
  });
  it('leaves arXiv ids and DOIs in the title', () => {
    expect(parseCapture('Read https://arxiv.org/abs/2401.12345v2', now).title).toBe('Read https://arxiv.org/abs/2401.12345v2');
    expect(parseCapture('Read this 10.1109/TIE.2024.1234567 #lit', now)).toEqual({ title: 'Read this 10.1109/TIE.2024.1234567', tags: ['lit'] });
  });
  it('deduplicates tags and gives an empty title for marker-only input', () => {
    expect(parseCapture('#a #a !high', now)).toEqual({ title: '', tags: ['a'], priority: 'high' });
    expect(parseCapture('   ', now)).toEqual({ title: '' });
  });
});

describe('resolveCaptureDate', () => {
  it('rejects shapes that are not real dates', () => {
    const now = new Date(2026, 0, 31);
    expect(resolveCaptureDate('tomorrow', now)).toBe('2026-02-01');
    expect(resolveCaptureDate('2026-13-01', now)).toBeUndefined();
    expect(resolveCaptureDate('noon', now)).toBeUndefined();
  });
});

describe('captureChips', () => {
  const now = new Date(2026, 9, 14, 12, 0);
  it('finds every part the backend will read, the last single value winning', () => {
    const text = 'Check coil #lab !low @today ^"Lab 302" >note !high @tomorrow 9:30 #thermal';
    expect(captureChips(text, now).map((c) => [c.kind, c.value])).toEqual([
      ['tag', 'lab'],
      ['tag', 'thermal'],
      ['priority', 'high'],
      ['due', '2026-10-15 09:30'],
      ['place', 'Lab 302'],
      ['type', 'note'],
    ]);
  });
  it('removes a chip and keeps the rest of the line, quotes included', () => {
    const text = 'Check coil @tomorrow 9:30 ^"Lab 302"';
    const due = captureChips(text, now).find((c) => c.kind === 'due');
    if (!due) throw new Error('no due chip');
    expect(removeChip(text, due)).toBe('Check coil ^"Lab 302"');
    expect(captureChips('plain words @alice', now)).toEqual([]);
  });
});

interface Vector {
  name: string;
  input: string;
  now?: string;
  title: string;
  due?: string;
  priority?: string;
  repeat?: string;
  tags?: string[];
  location?: string;
  kind?: string;
}

/** `YYYY-MM-DD HH:MM` as a local Date. */
function at(s: string): Date {
  const [d, t] = s.split(' ');
  const [y, mo, day] = (d ?? '').split('-').map(Number);
  const [h, mi] = (t ?? '').split(':').map(Number);
  return new Date(y ?? 0, (mo ?? 1) - 1, day ?? 1, h ?? 0, mi ?? 0);
}

describe('shared capture vectors (same file as core/capture.rs)', () => {
  const cases = vectors.cases as Vector[];
  it('has at least 80 cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(80);
  });
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const line = parseCaptureLine(c.input, at(c.now ?? vectors.defaultNow));
    expect(line.title).toBe(c.title);
    expect(line.due ?? null).toBe(c.due ?? null);
    expect(line.repeat ?? null).toBe(c.repeat ?? null);
    expect(line.priority).toBe(c.priority ?? 'normal');
    if (c.tags) expect(line.tags).toEqual(c.tags);
    if (c.location) expect(line.location).toBe(c.location);
    if (c.kind) expect(line.kind).toBe(c.kind);
  });
});

describe('captureParts', () => {
  const now = new Date(2026, 11, 18, 15, 0); // Fri 18 Dec 2026
  const typed = (text: string, spans: readonly (readonly [number, number])[]): string[] => spans.map(([a, b]) => text.slice(a, b));

  it('gives each part its kind, value and where it was typed', () => {
    const text = 'Pay rent friday 5pm #home p1';
    const parts = captureParts(text, now);
    expect(parts.map((p) => [p.kind, p.value, typed(text, p.spans)])).toEqual([
      ['tag', 'home', ['#home']],
      ['due', '2026-12-18 17:00', ['friday', '5pm']],
      ['priority', 'high', ['p1']],
    ]);
  });
  it('spans the connector and Chinese phrases inside a word', () => {
    const text = 'meet Sam at 5';
    expect(typed(text, captureParts(text, now)[0]?.spans ?? [])).toEqual(['at', '5']);
    const zh = '明天下午3点开会';
    const due = captureParts(zh, now).find((p) => p.kind === 'due');
    expect(due?.value).toBe('2026-12-19 15:00');
    expect(typed(zh, due?.spans ?? [])).toEqual(['明天', '下午3点']);
  });
  it('returns the repeat, and its first occurrence as the due part', () => {
    const text = 'Water plants every monday 8am';
    const parts = captureParts(text, now);
    expect(parts.map((p) => [p.kind, p.value])).toEqual([
      ['repeat', 'weekly on mon at 08:00'],
      ['due', '2026-12-21 08:00'],
    ]);
    expect(captureChips(text, now).map((c) => [c.kind, c.value, c.first])).toEqual([['repeat', 'weekly on mon at 08:00', '2026-12-21 08:00']]);
  });
  it('a repeat with its own date shows both chips; each removes only its words', () => {
    const text = 'Pay rent every month on 15th dec 20 #home';
    const chips = captureChips(text, now);
    expect(chips.map((c) => [c.kind, c.value])).toEqual([
      ['tag', 'home'],
      ['repeat', 'monthly on 15'],
      ['due', '2026-12-20'],
    ]);
    const [, repeat, due] = chips;
    if (!repeat || !due) throw new Error('missing chips');
    expect(removeChip(text, repeat)).toBe('Pay rent dec 20 #home');
    expect(removeChip(text, due)).toBe('Pay rent every month on 15th #home');
  });
  it('the repeat chip takes its time with it when removed', () => {
    for (const text of ['Standup every weekday at 9:30 #team', 'Gym 7am every sat #team']) {
      const chips = captureChips(text, now);
      expect(chips.map((c) => c.kind)).toEqual(['tag', 'repeat']);
      const repeat = chips.find((c) => c.kind === 'repeat');
      if (!repeat) throw new Error('no repeat chip');
      expect(removeChip(text, repeat).replace(/\s+/g, ' ')).toMatch(/^(Standup|Gym) #team$/);
    }
    expect(captureChips('每天早上8点 背单词', now).map((c) => [c.kind, c.value])).toEqual([['repeat', 'daily at 08:00']]);
  });
  it('a date without a time shows as the date only, as before', () => {
    expect(captureParts('Call mom tomorrow', now)).toEqual([{ kind: 'due', value: '2026-12-19', spans: [[9, 17]] }]);
  });
});

describe('removeChip with spans', () => {
  const now = new Date(2026, 11, 18, 15, 0);
  it('removes a plain-word due and its connector', () => {
    const text = 'meet Sam at 5 #work';
    const due = captureChips(text, now).find((c) => c.kind === 'due');
    if (!due) throw new Error('no due chip');
    expect(removeChip(text, due)).toBe('meet Sam #work');
  });
  it('cuts Chinese phrases out of a word without adding spaces', () => {
    const text = 'go 明天 下午3点开会';
    const due = captureChips(text, now).find((c) => c.kind === 'due');
    if (!due) throw new Error('no due chip');
    expect(removeChip(text, due)).toBe('go 开会');
    expect(removeChip('明天下午3点开会', captureChips('明天下午3点开会', now)[0] ?? due)).toBe('开会');
  });
  it('removes a repeat part', () => {
    const text = 'Standup every weekday at 9:30 #team';
    const repeat = captureParts(text, now).find((p) => p.kind === 'repeat');
    if (!repeat) throw new Error('no repeat part');
    expect(removeChip(text, repeat)).toBe('Standup at 9:30 #team');
  });
});

describe('describeCapture with plain words', () => {
  it('shows the words that set the due date and the repeat', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    expect(describeCapture('Pay rent friday 5pm p1', now)).toBe('Pay rent · high · due friday 5pm');
    expect(describeCapture('今晚9点看电影', now)).toBe('看电影 · due 今晚9点');
    expect(describeCapture('Gym every sat 7am', now)).toBe('Gym · repeat weekly on sat at 07:00');
  });
  it('parseCapture carries the repeat', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    expect(parseCapture('每月15号 交房租', now)).toEqual({ title: '交房租', due: '2027-01-15 09:00', repeat: 'monthly on 15' });
  });
});
