import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import { SWALLOWED_CATCH, SWALLOWED_CATCH_FILES, SWALLOWED_CATCH_IGNORES } from "./lib/lint/swallowedCatch.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  // no-undef, ON. eslint-config-next leaves it off (it assumes TypeScript is
  // doing this job); this codebase is JavaScript, so nothing was.
  //
  // What that cost: a module-scope component in TrackerRoom.js called a helper
  // declared INSIDE the component. Valid syntax, clean build, green tests - and
  // a ReferenceError that took the tracker board down in production for every
  // reader with at least one pick logged. Lint is the only tool that could have
  // seen it, and it was the one tool not looking.
  //
  // Enabling it cost nothing: the repo-wide violation count was exactly one,
  // and it was that bug.
  {
    files: ['app/**/*.js', 'components/**/*.js', 'lib/**/*.js', 'scripts/**/*.mjs'],
    rules: { 'no-undef': 'error' },
  },
  // SWALLOWED ERRORS (tue-guard). .catch(() => null / [] / {}) and empty catch blocks.
  // `warn` here so an edit shows them; the CI gate is lib/lint/swallowedCatch.test.mjs, which
  // fails on any site beyond swallowedCatch.baseline.json (448 on 1 Dec 2026, only goes down).
  {
    files: [...SWALLOWED_CATCH_FILES],
    ignores: [...SWALLOWED_CATCH_IGNORES],
    rules: { 'no-restricted-syntax': ['warn', ...SWALLOWED_CATCH] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // THE MOUNT TESTS' STUBS (lib/testing/stubDir.mjs). They are real .mjs files
    // written and unlinked while the suite runs, and eslint walking the tree at
    // that moment died on an ENOENT for one that had existed a millisecond
    // earlier. Ignoring the directory is half the fix; the other half is that
    // they are no longer written into app/ and components/ at all.
    "test-tmp/**",
  ]),
]);

export default eslintConfig;
