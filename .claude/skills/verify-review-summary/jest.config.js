const path = require("path");
const base = require("../../../test/jest.config");

module.exports = {
  ...base,
  rootDir: path.resolve(__dirname, "../../../test"),
  roots: [__dirname],
  testMatch: [path.join(__dirname, "replay.test.tsx")],
  testPathIgnorePatterns: [],
  collectCoverage: false,
  verbose: false,
  // Types are the product build's job. Skipping them here keeps a run short.
  transform: { "^.+\\.(ts|tsx|js|jsx|mjs)$": ["ts-jest", { isolatedModules: true, diagnostics: false }] },
  globals: {}
};
