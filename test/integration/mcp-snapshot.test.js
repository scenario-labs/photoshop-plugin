"use strict";
// The shared MCP standard (scenario-labs/components, policy/mcp.md, MCP-7):
// the tools as the real helper sends them over stdio, committed in
// test/mcp/tools.json, which CI checks with mcp-check. This test writes the
// snapshot when UPDATE_MCP_SNAPSHOT=1 and fails when the committed one
// differs, so it cannot go stale.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnHelper } = require("../helpers/mcp-client.js");
const { freePort, newToken } = require("../helpers/fakes.js");
const { SUPPORTED_VERSIONS } = require("../../helper/src/mcp.js");

const SNAPSHOT = path.join(__dirname, "..", "mcp", "tools.json");
const REFRESH = "UPDATE_MCP_SNAPSHOT=1 node test/run.js mcp-snapshot";

test("test/mcp/tools.json is what the helper sends: its instructions and tools/list", async (t) => {
  const port = await freePort();
  const h = spawnHelper({ env: { SCENARIO_PHOTOSHOP_PORT: String(port), SCENARIO_PHOTOSHOP_TOKEN: newToken() } });
  t.after(() => h.close());
  // The newest protocol version, so each tool is listed with every field a client can get.
  const init = await h.initialize("mcp-snapshot", SUPPORTED_VERSIONS[0]);
  const list = await h.request("tools/list", {});
  assert.equal(list.result.nextCursor, undefined, "one page holds every tool");
  const text = JSON.stringify({ instructions: init.result.instructions, tools: list.result.tools }, null, 2) + "\n";
  if (process.env.UPDATE_MCP_SNAPSHOT === "1") {
    assert.ok(!process.env.CI, "CI checks the snapshot; it never writes it");
    fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
    fs.writeFileSync(SNAPSHOT, text);
    return;
  }
  assert.ok(fs.existsSync(SNAPSHOT), `test/mcp/tools.json is missing: run ${REFRESH}`);
  // A checkout with core.autocrlf may end its lines with CRLF; JSON escapes
  // the line breaks inside strings, so this hides no change of text.
  const committed = fs.readFileSync(SNAPSHOT, "utf8").replace(/\r\n/g, "\n");
  assert.equal(committed, text, `test/mcp/tools.json differs from what the helper sends: run ${REFRESH} and commit it`);
});
