import { hasMongoOperatorKeys } from '../../src/middleware/rejectMongoOperators';

describe('hasMongoOperatorKeys', () => {
  it.each([
    [{ email: 'a@b.c', password: 'x' }, false],
    [{ tags: ['a', 'b'] }, false],
    ['plain string', false],
    [null, false],
    [{ password: { $ne: '' } }, true],
    [{ $where: 'sleep(1000)' }, true],
    [{ 'profile.role': 'admin' }, true],
    [{ list: [{ ok: 1 }, { $gt: 0 }] }, true],
  ])('%j -> %s', (input, expected) => {
    expect(hasMongoOperatorKeys(input)).toBe(expected);
  });

  it('treats absurdly deep nesting as hostile', () => {
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let i = 0; i < 50; i += 1) {
      const next: Record<string, unknown> = {};
      deep.child = next;
      deep = next;
    }
    expect(hasMongoOperatorKeys(root)).toBe(true);
  });
});
