const config = require("./jest.config");
const liveTests = require("./jest.live-tests");

module.exports = {
  ...config,
  testPathIgnorePatterns: [...config.testPathIgnorePatterns, ...liveTests]
};
