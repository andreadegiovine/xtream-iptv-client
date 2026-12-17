/**
 * @jest-environment node
 */
const { cssProblemsOf } = require('../../scripts/check-dist.js');

test('check-dist: the CSS the oldest TV browser (Chromium 76) cannot read is refused', () => {
  expect(cssProblemsOf('.a{display:flex;gap:4px}')).toHaveLength(1);
  expect(cssProblemsOf('.a{display:flex;row-gap:4px;column-gap:2px}')).toHaveLength(2);
  expect(cssProblemsOf('.b{display:grid;gap:4px}')).toEqual([]);
  expect(cssProblemsOf('.c{aspect-ratio:16/9}')[0]).toMatch(/aspect-ratio/);
  expect(cssProblemsOf('.d{inset:0}')[0]).toMatch(/inset/);
  expect(cssProblemsOf('.e{margin:0 8px;padding-bottom:150%}')).toEqual([]);
});
