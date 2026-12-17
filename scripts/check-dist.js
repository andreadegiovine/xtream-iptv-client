/*
 * Fails when the build holds what the oldest TV browser (Chromium 76, Tizen 6.0) cannot read:
 * - JavaScript syntax beyond ES2019 (e.g. `??` or `?.` written by the minifier);
 * - CSS properties it does not have: `gap` outside a grid (flex gap: Chromium 84), `aspect-ratio` (88), `inset` (87).
 */
const fs = require('fs');
const path = require('path');
// acorn is installed with webpack.
const acorn = require('acorn');
const postcss = require('postcss');

const dist = path.resolve(__dirname, '..', 'dist');

/** What a stylesheet uses that Chromium 76 lacks: one line per rule (read with postcss, installed with the CSS loaders). */
function cssProblemsOf(css) {
  const problems = [];
  postcss
    .parse(css)
    .walkRules((rule) => {
      let grid = false;
      rule.walkDecls('display', (decl) => {
        if (/grid/.test(decl.value)) grid = true;
      });
      rule.walkDecls((decl) => {
        const prop = decl.prop.toLowerCase();
        if ((prop === 'gap' || prop === 'row-gap' || prop === 'column-gap') && !grid) problems.push(`${rule.selector}: ${prop} outside a grid (flex gap needs Chromium 84)`);
        if (prop === 'aspect-ratio') problems.push(`${rule.selector}: aspect-ratio needs Chromium 88`);
        if (prop === 'inset' || prop.indexOf('inset-') === 0) problems.push(`${rule.selector}: ${prop} needs Chromium 87`);
      });
    });
  return problems;
}
/** Checks the build in dist/: exits with 1 (and what is wrong) when the TV could not read it. */
function main() {
  const files = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(full);
    });
  };
  walk(path.join(dist, 'js'));
  walk(path.join(dist, 'service'));

  let failed = 0;
  files.forEach((file) => {
    try {
      acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 2019 });
    } catch (err) {
      failed += 1;
      const source = fs.readFileSync(file, 'utf8');
      const at = err.pos || 0;
      console.error(`${path.relative(dist, file)}: ${err.message}\n  ...${source.slice(Math.max(0, at - 60), at + 40)}...`);
    }
  });
  // CSS: every rule of the built stylesheets.
  const cssFiles = [];
  const walkCss = (dir) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkCss(full);
      else if (entry.name.endsWith('.css')) cssFiles.push(full);
    });
  };
  walkCss(path.join(dist, 'css'));
  cssFiles.forEach((file) => {
    cssProblemsOf(fs.readFileSync(file, 'utf8')).forEach((problem) => {
      failed += 1;
      console.error(`${path.relative(dist, file)}: ${problem}`);
    });
  });

  if (!files.length) {
    console.error('check-dist: nothing to check, run the build first.');
    process.exit(1);
  }
  if (failed) process.exit(1);
  console.log(`check-dist: ${files.length} files parse as ES2019; ${cssFiles.length} stylesheets without flex gap, aspect-ratio or inset.`);
}

module.exports = { cssProblemsOf };
if (require.main === module) main();
