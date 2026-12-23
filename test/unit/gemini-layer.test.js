"use strict";
// Gemini image models take the layer (reported 2026-12-08): they have no
// `image` input, so until catalog-map named `referenceImages` as their
// capture input, every action on the layer or a selection left them out of
// the Model menu and All models refused them.

const test = require("node:test");
const assert = require("node:assert/strict");
const schemaMod = require("../../plugin/src/forms/schema.js");
const quotes = require("../../plugin/src/forms/quotes.js");
const editMod = require("../../plugin/src/lanes/edit.js");
const { records } = require("../helpers/fixture-scenario.js");
const { bootGenerate } = require("../helpers/generate-sim.js");
const { waitFor } = require("../helpers/fakes.js");

const PRO = "model_google-gemini-pro-image-editing";
const GEMINI = [PRO, "model_google-gemini-nano-banana-2-1", "model_google-gemini-3-1-flash", "model_google-gemini-3-1-flash-lite-image"];
const LAYER_DOC = { id: 7, title: "scene.psd", width: 1600, height: 1067, layers: [{ name: "Hero", kind: "pixel", frame: { left: 200, top: 100, width: 600, height: 900 } }, { name: "Background", background: true }] };

test("catalog-map: each Gemini image model gets the capture in referenceImages, priced by count", () => {
  for (const id of GEMINI) {
    const facts = schemaMod.modelFacts(id);
    assert.equal(facts.capture_input, "referenceImages", id);
    assert.deepEqual(facts.price_inputs, { referenceImages: { rule: "count" } }, id);
  }
});

test("schema: each Gemini image model as recorded takes the layer through its first reference", () => {
  for (const id of GEMINI) {
    assert.ok(records[id], id + " is recorded");
    const g = schemaMod.normalize(records[id]);
    assert.equal(g.capture_input, "reference", id);
    assert.equal(g.capture_input_name, "referenceImages", id);
    assert.equal(g.takes_input, "numOutputs", id);
    assert.equal(g.size_inputs.kind, "ratio_enum", id);
    const refs = g.file_inputs.find((f) => f.name === "referenceImages");
    assert.deepEqual(quotes.ruleFor(g, refs), { rule: "count" }, id);
  }
});

test("edit view: an edit on a layer with Gemini 3.0 Pro sends the capture as referenceImages", () => {
  const g = schemaMod.normalize(records[PRO]);
  const layer = { id: 3, name: "Hero", visible: true, bounds: { left: 200, top: 100, width: 600, height: 900 }, kind: "pixel", background: false, locked: false, has_mask: false };
  const v = editMod.editView(g, { doc: { id: 7, width: 1600, height: 1067, title: "scene.psd" }, selection: null, selection_raw: null, layer }, { prompt: "warm rim light from the left", takes: 1 });
  assert.equal(v.blocked, null);
  assert.equal(v.capture.spec.capture_input, "referenceImages");
  assert.equal(v.capture.spec.mask_input, null, "no mask input: the placement masks the take");
  assert.equal(v.request.parameters.aspectRatio, "3:2", "the ratio closest to the canvas");
  assert.equal(v.request.parameters.referenceImages, undefined, "the capture is filled in after upload");
});

test("panel: All models accepts Gemini 3.0 Pro for Relight on a layer", async (t) => {
  const { app, ps } = await bootGenerate(t, { docs: [LAYER_DOC], active: 7 });
  ps.entrypoints.panels.scenarioPanel.show();
  await waitFor(() => app.controller.state().active, { label: "panel shown" });
  const ctl = app.controller;
  ctl.selectAction("relight");
  await waitFor(() => ctl.state().action === "relight", { label: "Relight" });
  const ok = await ctl.chooseModel({ id: PRO, name: "Gemini 3.0 Pro", type: "custom" });
  assert.equal(ok, true);
  assert.ok(Object.values(ctl.state().models).includes(PRO), "the Model chip shows Gemini 3.0 Pro");
  assert.doesNotMatch(String(ctl.state().note || ""), /can't take the layer/);
  // Relight's menu lists its own models; the one chosen in All models joins
  // them, checked (live 2026-12-22: it ran, but the menu showed only Sunburst).
  const items = (await ctl.menu("model")).groups.flatMap((g) => g.items);
  assert.deepEqual(items.filter((i) => i.checked).map((i) => i.value), [PRO]);
  assert.equal(items[0].value, null, "the recommended model is still first");
});

test("panel: a model chosen in All models stays shown, checked, in the Model menu of Make versions", async (t) => {
  const { app, ps } = await bootGenerate(t, { docs: [LAYER_DOC], active: 7 });
  ps.entrypoints.panels.scenarioPanel.show();
  await waitFor(() => app.controller.state().active, { label: "panel shown" });
  const ctl = app.controller;
  ctl.selectAction("versions");
  await waitFor(() => ctl.state().action === "versions", { label: "Make versions" });
  await app.catalog.ensure();
  // Qwen Image Edit: recorded, and not among the recorded catalog's first rows.
  const qwen = "model_qwen-image-edit-2511";
  const before = (await ctl.menu("model")).groups.flatMap((g) => g.items);
  assert.ok(!before.some((i) => i.value === qwen), "not offered before it is chosen");
  assert.equal(await ctl.chooseModel(app.catalog.find(qwen)), true);
  const after = (await ctl.menu("model")).groups.flatMap((g) => g.items);
  assert.deepEqual(after.filter((i) => i.checked).map((i) => i.value), [qwen]);
  // Picking the recommended model in All models checks the Recommended row.
  assert.equal(await ctl.chooseModel(app.catalog.find("model_openai-gpt-image-2-5-flare")), true);
  const back = (await ctl.menu("model")).groups.flatMap((g) => g.items);
  assert.deepEqual(back.filter((i) => i.checked).map((i) => i.value), [null]);
});

test("panel: a model picked for one action changes nothing when the action changes during the schema read", async (t) => {
  const { app, ps } = await bootGenerate(t, { docs: [LAYER_DOC], active: 7 });
  ps.entrypoints.panels.scenarioPanel.show();
  await waitFor(() => app.controller.state().active, { label: "panel shown" });
  const ctl = app.controller;
  ctl.selectAction("versions");
  await waitFor(() => ctl.state().action === "versions", { label: "Make versions" });
  await app.catalog.ensure();
  const before = ctl.state().models;
  const row = app.catalog.find("model_qwen-image-edit-2511");
  assert.ok(row, "the model is in the recorded catalog");
  // The picker stays open while a layer or selection change switches the action.
  const pick = ctl.chooseModel(row);
  ctl.selectAction("relight");
  assert.equal(await pick, false);
  assert.equal(ctl.state().action, "relight");
  assert.deepEqual(ctl.state().models, before, "neither action's model changed");
  assert.equal(ctl.state().note, ctl.TEXT.pick_dropped(row.name), "the panel says why, not that the model can't take the layer");
  // The same pick with no change of action is taken, and the note goes.
  assert.equal(await ctl.chooseModel(row), true);
  assert.equal(ctl.state().note, "");
});
