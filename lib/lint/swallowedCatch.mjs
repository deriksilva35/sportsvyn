// lib/lint/swallowedCatch.mjs - tue-guard (c): a swallowed error fails the build.
//
// The 3 Nov lobby outage was `await lobbyV3(...).catch(() => null)`: the throw went nowhere, not to
// app_errors, not to the Vercel log, and the lobby was blank for every signed-in reader. These four
// shapes swallow an error with no trace:
//     .catch(() => null)     .catch(() => [])     .catch(() => ({}))     catch (e) {}
// A catch that logs (pageCatch, lobbySection, console.error, recordWithin) or returns something
// computed is not matched.
//
// ONE LIST, TWO READERS: eslint.config.mjs (as `warn`, so `npx eslint <file>` shows them while you
// edit) and lib/lint/swallowedCatch.test.mjs, which is the CI gate (the required check runs the suite,
// not eslint). The test lints the source tree with ONLY this rule and compares against
// swallowedCatch.baseline.json: the 448 sites on main on 1 Dec 2026 (the 3 Nov audit's filed lines,
// docs/reports/2026-11-03-page-catch-audit.md, are among them). A file over its baseline count fails;
// a file under it fails too, until the baseline is lowered, so the number only goes down.
//
// To keep a deliberate one, give the catch a body that says why (a comment inside an empty block is
// still an empty block to this rule, so return the value explicitly or log it).

export const SWALLOWED_CATCH = Object.freeze([
  {
    selector: "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression.arguments:first-child[body.type='Literal'][body.raw='null']",
    message: 'Swallowed error: .catch(() => null) hides the throw. Log it (pageCatch / recordWithin / console.error) or let it throw.',
  },
  {
    selector: "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression.arguments:first-child[body.type='ArrayExpression'][body.elements.length=0]",
    message: 'Swallowed error: .catch(() => []) hides the throw. Log it (pageCatch / recordWithin / console.error) or let it throw.',
  },
  {
    selector: "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression.arguments:first-child[body.type='ObjectExpression'][body.properties.length=0]",
    message: 'Swallowed error: .catch(() => ({})) hides the throw. Log it (pageCatch / recordWithin / console.error) or let it throw.',
  },
  {
    selector: 'CatchClause > BlockStatement.body[body.length=0]',
    message: 'Swallowed error: empty catch block. Log it, handle it, or let it throw.',
  },
]);

/** Where the rule applies (source only; tests and the mount-test stubs are out). */
export const SWALLOWED_CATCH_FILES = Object.freeze([
  'app/**/*.js', 'components/**/*.js', 'lib/**/*.js', 'lib/**/*.mjs',
  'scripts/**/*.mjs', 'crew/**/*.mjs', 'services/**/*.mjs', 'proxy.js',
]);
export const SWALLOWED_CATCH_IGNORES = Object.freeze(['**/*.test.mjs', '**/*.test.js', 'test-tmp/**']);
