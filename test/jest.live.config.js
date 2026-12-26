const config = require("./jest.config");
const liveTests = require("./jest.live-tests");

module.exports = {
  ...config,
  collectCoverage: false,
  testMatch: liveTests.map((file) => `<rootDir>/../${file}`)
};
