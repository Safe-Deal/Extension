// Checks the review summary rules: TLC over ReviewSummary.tla, then a replay of the model's
// behaviours against the real worker, store sync and Reviews component.
// Usage, from anywhere in the repo: node .claude/skills/verify-review-summary/check.mjs
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SKILL, "../../..");
const WORK = path.join(REPO, ".tmp/verify-review-summary");
const TOOLS = path.join(WORK, "tools");
const RUNS = path.join(WORK, "runs");
const PARALLEL_TLC = 4;

const TLC = {
  url: "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar",
  sha256: "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
};
const JRE_VERSION = "21.0.9_10";
const JRE_SHA256 = {
  aarch64_mac: "1f7f6506b598e85d7d8ff8b36563d98657d2d81b16bfca3cd242d7906cfbd11b",
  x64_mac: "945abc49249f1e89a2a6a008d70d63dc42b25bbe5e1711ff97aeec70063008d2",
  aarch64_linux: "1d041073c65e834bdb4da732485a54ff829859dcd1549e7992f15bd73341be29",
  x64_linux: "aeab55d064a1a27a3744b0880b9b414077b4ed2b1790817eea3df60aec946431"
};

const TODAY = { PerProductStore: true, ProductInCacheKey: true, FailureStopsSpinner: true };
const SHARED_STORE = { ...TODAY, PerProductStore: false };
const ONE_TAB = ["t1"];
const TWO_TABS = ["t1", "t2"];
const ALL_RULES = ["OwnReviews", "OwnError", "GetsAnswer", "CacheHonest"];

// Each run is one design in one scope. `breaks` names the one rule it must break. Otherwise all `rules` must hold.
const HOLDS = [
  {
    name: "one-at-a-time",
    about: "one tab, each summary finishes before the next, no failures",
    tabs: ONE_TAB,
    rules: ALL_RULES
  },
  {
    name: "failures",
    about: "one tab, one at a time, summaries may fail",
    tabs: ONE_TAB,
    failures: true,
    rules: ALL_RULES
  },
  {
    name: "everything",
    about: "two tabs, overlapping requests, failures",
    tabs: TWO_TABS,
    overlap: true,
    failures: true,
    rules: ALL_RULES
  }
];
// Bugs that are still in the code. Each names the rule it breaks, like a broken variant.
const KNOWN_FINDINGS = [];
const BROKEN_VARIANTS = [
  {
    name: "variant-shared-store-two-tabs",
    about: "one store entry for all products: tab 1 shows X, tab 2 opens Y, and tab 1 switches to Y's reviews",
    tabs: TWO_TABS,
    design: SHARED_STORE,
    breaks: "OwnReviews"
  },
  {
    name: "variant-shared-store-quick-navigation",
    about: "one store entry for all products: X's late answer replaces Y's on Y's page",
    tabs: ONE_TAB,
    overlap: true,
    design: SHARED_STORE,
    breaks: "OwnReviews"
  },
  {
    name: "variant-shared-store-error",
    about: "one store entry for all products: Y fails, and X shows the error although X's summary succeeded",
    tabs: TWO_TABS,
    failures: true,
    design: SHARED_STORE,
    breaks: "OwnError"
  },
  {
    name: "variant-shared-cache-key",
    about: "cachingKey without productId",
    tabs: ONE_TAB,
    design: { ...TODAY, ProductInCacheKey: false },
    breaks: "CacheHonest"
  },
  {
    name: "variant-shared-cache-key-panel",
    about: "cachingKey without productId, seen on the panel",
    tabs: ONE_TAB,
    design: { ...TODAY, ProductInCacheKey: false },
    breaks: "OwnReviews"
  },
  {
    name: "variant-spinner-stuck",
    about: "a failure leaves the loading entry in place",
    tabs: ONE_TAB,
    failures: true,
    design: { ...TODAY, FailureStopsSpinner: false },
    breaks: "GetsAnswer"
  }
];
const REPLAY_SCOPE = {
  name: "replay",
  tabs: TWO_TABS,
  overlap: true,
  failures: true,
  visits: 2,
  record: true,
  rules: ["PrintBehaviour"]
};

const run = (command, args, options = {}) =>
  new Promise((resolve) => {
    execFile(command, args, { cwd: REPO, maxBuffer: 1 << 28, ...options }, (error, stdout, stderr) =>
      resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, out: `${stdout}${stderr}` })
    );
  });

const download = async ({ url, sha256 }, file) => {
  if (!fs.existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    fs.writeFileSync(`${file}.part`, Buffer.from(await response.arrayBuffer()));
    fs.renameSync(`${file}.part`, file);
  }
  const actual = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== sha256) throw new Error(`${file} has checksum ${actual}, expected ${sha256}. Delete it and rerun.`);
};

const installTools = async () => {
  const system = { darwin: "mac", linux: "linux" }[process.platform];
  const platform = `${process.arch === "arm64" ? "aarch64" : process.arch}_${system}`;
  if (!JRE_SHA256[platform])
    throw new Error(`No pinned Java runtime for ${process.platform} ${process.arch}. Use macOS or Linux.`);
  const jar = path.join(TOOLS, "tla2tools.jar");
  const archive = path.join(TOOLS, `jre-${JRE_VERSION}-${platform}.tar.gz`);
  const jre = path.join(TOOLS, `jre-${JRE_VERSION}-${platform}`);
  const java = path.join(jre, system === "mac" ? "Contents/Home/bin/java" : "bin/java");
  fs.mkdirSync(TOOLS, { recursive: true });
  const release = `jdk-${JRE_VERSION.replace("_", "%2B")}`;
  const jreUrl = `https://github.com/adoptium/temurin21-binaries/releases/download/${release}/OpenJDK21U-jre_${platform}_hotspot_${JRE_VERSION}.tar.gz`;
  await Promise.all([download(TLC, jar), download({ url: jreUrl, sha256: JRE_SHA256[platform] }, archive)]);
  if (!fs.existsSync(java)) {
    fs.mkdirSync(jre, { recursive: true });
    execFileSync("tar", ["-xzf", archive, "-C", jre, "--strip-components=1"]);
  }
  // TLC looks up this machine's name at startup, which can stall for seconds on macOS.
  const hosts = path.join(TOOLS, "hosts");
  fs.writeFileSync(hosts, `127.0.0.1 localhost ${os.hostname()}\n`);
  return { java, jar, hosts };
};

const constant = (value) =>
  Array.isArray(value) ? `{${value.map((item) => `"${item}"`).join(", ")}}` : String(value).toUpperCase();

const writeSpec = ({
  name,
  tabs,
  overlap = false,
  failures = false,
  record = false,
  visits = 3,
  design = TODAY,
  rules,
  breaks
}) => {
  const dir = path.join(RUNS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(SKILL, "ReviewSummary.tla"), path.join(dir, "ReviewSummary.tla"));
  const constants = {
    Tabs: tabs,
    Products: ["X", "Y"],
    MaxVisits: visits,
    Overlap: overlap,
    Failures: failures,
    Record: record,
    ...design
  };
  const lines = [
    "SPECIFICATION Spec",
    "CONSTANTS",
    ...Object.entries(constants).map(([key, value]) => `  ${key} = ${constant(value)}`),
    ...(rules ?? [breaks]).map((rule) => `INVARIANT ${rule}`)
  ];
  fs.writeFileSync(path.join(dir, "ReviewSummary.cfg"), `${lines.join("\n")}\n`);
  return dir;
};

const runTlc = async ({ java, jar, hosts }, scenario) => {
  const dir = writeSpec(scenario);
  // TLC unpacks and deletes its standard modules in the temp folder, so parallel runs must not share one.
  const temp = path.join(dir, "temp");
  fs.mkdirSync(temp);
  const args = [
    "-Xmx1g",
    "-XX:+UseParallelGC",
    `-Djdk.net.hosts.file=${hosts}`,
    `-Djava.io.tmpdir=${temp}`,
    "-jar",
    jar,
    "-workers",
    "1",
    "-metadir",
    path.join(dir, "states"),
    "ReviewSummary.tla"
  ];
  const { out } = await run(java, args, { cwd: dir });
  for (const scratch of ["states", "temp"]) fs.rmSync(path.join(dir, scratch), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, "tlc.out"), out);
  const broken = out.match(/Invariant (\w+) is violated/)?.[1] ?? null;
  const finished = out.includes("Model checking completed. No error has been found.");
  const states = out.match(/([\d,]+) distinct states found/g)?.pop() ?? "no states";
  return { out, broken, finished, states };
};

const judge = (scenario, { broken, finished, states }) => {
  const label = `${scenario.name} (${scenario.about})`;
  if (!broken && !finished)
    return { ok: false, line: `ERROR    ${label}: TLC did not finish, see runs/${scenario.name}/tlc.out` };
  if (scenario.breaks) {
    if (broken !== scenario.breaks)
      return { ok: false, line: `CHANGED  ${label}: expected ${scenario.breaks} to break, but it held` };
    const kind = KNOWN_FINDINGS.includes(scenario) ? "FINDING " : "CAUGHT  ";
    return { ok: true, line: `${kind} ${label}: breaks ${broken}` };
  }
  if (broken) return { ok: false, line: `BROKEN   ${label}: ${broken}, see runs/${scenario.name}/tlc.out` };
  return { ok: true, line: `HOLDS    ${label}: ${scenario.rules.join(", ")}, ${states}` };
};

// TLC prints TLA+ values and wraps long lines, so turn each printed behaviour into JSON.
const parseBehaviours = (out) =>
  out
    .split(/<<\s*"BEHAVIOUR",/)
    .slice(1)
    .map((chunk) => {
      const text = chunk.slice(0, chunk.search(/>>\s*>>\s*>>/)).replace(/\s+/g, " ");
      const json = `${text}>>>>`.replaceAll("[", "{").replaceAll("]", "}").replaceAll("<<", "[").replaceAll(">>", "]");
      return JSON.parse(json.replace(/(\w+) \|->/g, '"$1":')).map(
        ([action, tab, product, id, outcome, patches, shown]) => ({
          action,
          tab,
          product,
          id,
          outcome,
          patches,
          shown
        })
      );
    });

const runReplay = async (tools) => {
  const { out, finished } = await runTlc(tools, REPLAY_SCOPE);
  const printed = finished ? parseBehaviours(out) : [];
  // Tabs and products are interchangeable names, so replay one behaviour from each group of renamings.
  const behaviours = printed.filter(([first]) => first.tab === "t1" && first.product === "X");
  if (behaviours.length === 0)
    return { ok: false, line: "ERROR    replay: TLC printed no behaviours, see runs/replay/tlc.out" };
  const file = path.join(RUNS, "replay/behaviours.json");
  fs.writeFileSync(file, JSON.stringify(behaviours));
  const jest = path.join(REPO, "node_modules/jest/bin/jest.js");
  const result = await run(process.execPath, [jest, "--config", path.join(SKILL, "jest.config.js"), "--silent"], {
    env: { ...process.env, REVIEW_SUMMARY_BEHAVIOURS: file }
  });
  fs.writeFileSync(path.join(RUNS, "replay/jest.out"), result.out);
  if (result.code === 0)
    return {
      ok: true,
      line: `MATCHES  replay: the real code did what the model says in ${behaviours.length} behaviours, which cover all ${printed.length} after renaming tabs and products`
    };
  const reason = result.out.match(/REPLAY MISMATCH[\s\S]*?END MISMATCH/)?.[0] ?? "see runs/replay/jest.out";
  return { ok: false, line: `DIFFERS  replay: the real code does not do what the model says\n${reason}` };
};

const coverage = () => {
  const skill = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const syncCommit = skill.match(/^Sync commit: `([0-9a-f]{7,40})`$/m)?.[1];
  const files = [...skill.matchAll(/^\| `(src\/[^`]+)` +\|/gm)].map(([, file]) => file);
  if (!syncCommit || files.length === 0)
    throw new Error("SKILL.md must keep its `Sync commit:` line and its coverage table.");
  const changed = execFileSync("git", ["diff", "--name-only", syncCommit, "--", ...files], {
    cwd: REPO,
    encoding: "utf8"
  });
  return { syncCommit, changed: changed.trim().split("\n").filter(Boolean) };
};

const { syncCommit, changed } = coverage();
const tools = await installTools();
fs.rmSync(RUNS, { recursive: true, force: true });
const queue = [...HOLDS, ...KNOWN_FINDINGS, ...BROKEN_VARIANTS];
const verdicts = new Map();
const drain = async () => {
  for (let next = queue.shift(); next; next = queue.shift()) verdicts.set(next, judge(next, await runTlc(tools, next)));
};
const [replay] = await Promise.all([runReplay(tools), ...Array.from({ length: PARALLEL_TLC }, drain)]);

const results = [
  ...[...HOLDS, ...KNOWN_FINDINGS, ...BROKEN_VARIANTS].map((scenario) => verdicts.get(scenario)),
  replay
];
for (const { line } of results) console.log(line);
if (changed.length > 0) console.log(`REVIEW   covered code changed since ${syncCommit}: ${changed.join(", ")}`);
const ok = results.every((result) => result.ok);
console.log(
  `RESULT ${ok ? `AS EXPECTED, with ${KNOWN_FINDINGS.length} known findings still open` : "NOT AS EXPECTED"}. Output: ${path.relative(REPO, RUNS)}`
);
process.exit(ok ? 0 : 1);
