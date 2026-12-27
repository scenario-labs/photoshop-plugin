"use strict";
// The published skill (skills/scenario-photoshop/SKILL.md): the house rules of
// AGENTS.md, and its tools, arguments and error types against shared/. The
// Agent Skills reference validator runs in CI's skills job.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const text = read("skills/scenario-photoshop/SKILL.md");
const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
const catalog = JSON.parse(read("shared/catalog.json"));
const errors = JSON.parse(read("shared/errors.json"));
const tools = new Map(catalog.tools.map((t) => [t.name, Object.keys(t.inputSchema.properties || {})]));

test("the frontmatter holds name, description and license only", () => {
  assert.deepEqual(front.split("\n").map((l) => l.split(":")[0]), ["name", "description", "license"]);
  assert.match(front, /^name: scenario-photoshop$/m);
  const description = JSON.parse(/^description: (".*")$/m.exec(front)[1]);
  assert.match(description, /^Use when /);
  assert.ok(description.length < 500, `${description.length} characters`);
});

test("the body stays under 2500 words, installs no skill and says how to load a sibling", () => {
  const words = body.split(/\s+/).filter(Boolean).length;
  assert.ok(words < 2500, `${words} words`);
  assert.doesNotMatch(body, /\bskills(@\S*)? +add\b/);
  const flat = body.replace(/\s+/g, " ");
  assert.ok(flat.includes("If a sibling skill named here is missing from your available skills, load it with `skill_get` (Scenario MCP) or ask the user to install it (https://github.com/scenario-labs/skills#install); unattended, proceed from tool schemas and flag the gap."));
});

test("every call it shows is a tool of the catalog with arguments the tool has", () => {
  const calls = [...body.matchAll(/`([a-z]+(?:_[a-z]+)+)\(([^)`]*)\)`/g)];
  assert.ok(calls.length >= 8, `${calls.length} calls found`);
  for (const [, name, args] of calls) {
    assert.ok(tools.has(name), name);
    for (const a of args.replace(/"[^"]*"/g, "").split(",").map((x) => x.split(/[:=]/)[0].trim()).filter(Boolean)) {
      assert.ok(tools.get(name).includes(a), `${name}(${a})`);
    }
  }
  // The worked example: `tool` with `{"argument": ...}`.
  const examples = [...body.matchAll(/`([a-z]+(?:_[a-z]+)+)` with\s+`\{([^`]*)\}`/g)];
  assert.ok(examples.length >= 6, `${examples.length} examples found`);
  for (const [, name, args] of examples) {
    assert.ok(tools.has(name), name);
    for (const [, key] of args.matchAll(/"([a-z_]+)":/g)) assert.ok(tools.get(name).includes(key), `${name} ${key}`);
  }
});

test("it names every tool of the catalog", () => {
  const missing = [...tools.keys()].filter((name) => !body.includes(`\`${name}`));
  assert.deepEqual(missing, []);
});

test("every error type it names exists", () => {
  const known = new Set(JSON.stringify(errors).match(/[A-Z][A-Za-z]+/g));
  const named = new Set([...body.matchAll(/`([A-Z][a-z]+(?:[A-Z][A-Za-z]*)+)`/g)].map((m) => m[1]));
  assert.ok(named.size >= 20, `${named.size} types found`);
  assert.deepEqual([...named].filter((n) => !known.has(n)), []);
});
