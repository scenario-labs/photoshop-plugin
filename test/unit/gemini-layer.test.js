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

// The panel as a person uses it: clicks on the real markup, through main.js,
// create-view.js and the picker (test/helpers/fake-dom.js).
function attached(doc, el) {
  for (let n = el; n; n = n.parentNode) if (n.id && doc.els.get(n.id) === n) return true;
  return false;
}
const shownAll = (doc, attr, value) => doc.all.filter((e) => e.getAttribute(attr) !== null && (value === undefined || e.getAttribute(attr) === String(value)) && attached(doc, e));
const inPop = (doc, e) => {
  for (let n = e; n; n = n.parentNode) if (n === doc.byId("pop")) return true;
  return false;
};
async function openModelMenu(doc) {
  const chip = shownAll(doc, "data-pop", "model")[0];
  assert.ok(chip, "a Model chip");
  chip.click();
  await waitFor(() => doc.byId("pop").getAttribute("data-menu") === "model" && doc.byId("pop").style.display !== "none", { label: "Model menu open" });
}
const menuRow = (doc, value) => shownAll(doc, "data-value", value).find((e) => inPop(doc, e));
async function openAllModels(doc) {
  await openModelMenu(doc);
  const all = await waitFor(() => doc.all.find((e) => e.className === "mi" && inPop(doc, e) && attached(doc, e) && e.textContent.includes("All models")), { label: "All models in the Model menu" });
  all.click();
  await waitFor(() => doc.shown("view-picker"), { label: "the picker open" });
}
async function pickerRow(doc, id) {
  doc.type("picker-search", id.replace(/^model_/, "").replace(/-/g, " "));
  return waitFor(() => shownAll(doc, "data-model", id)[0], { label: id + " in the picker" });
}
async function bootPanel(t, opts = {}) {
  const sim = await bootGenerate(t, { docs: [LAYER_DOC], active: 7, ...opts });
  sim.ps.entrypoints.panels.scenarioPanel.show();
  await waitFor(() => sim.app.controller.state().active && sim.app.controller.state().kind === "cutout", { label: "the panel on a cut-out" });
  return sim;
}
const geminiPrice = (model) => (model === PRO ? { status: 200, body: { creativeUnitsCost: 26.75, creativeUnitsDiscount: 0, costDetails: { "custom-generation": 25, "quality-gate": 1.75 } } } : undefined);

test("panel: Relight to scene offers Gemini 3.0 Pro in its Model menu; a click prices Relight with it", async (t) => {
  const { app, doc, mock } = await bootPanel(t, { mockOpts: { answer: geminiPrice } });
  const ctl = app.controller;
  shownAll(doc, "data-act", "relight")[0].click();
  await waitFor(() => ctl.state().action === "relight", { label: "Relight" });
  await openModelMenu(doc);
  const row = await waitFor(() => menuRow(doc, PRO), { label: "Gemini 3.0 Pro in Relight's Model menu" });
  assert.equal(menuRow(doc, ""), shownAll(doc, "data-value").filter((e) => inPop(doc, e))[0], "the recommended model is still first");
  row.click();
  assert.equal(ctl.state().models["a:relight"], PRO, "the Model chip shows Gemini 3.0 Pro");
  assert.equal(ctl.state().note, "");
  // The price check: the capture as one stand-in in referenceImages, no
  // mask and nothing for the video input Gemini 3.0 Pro does not have.
  const check = await waitFor(() => mock.priceChecks.filter((p) => p.model === PRO).at(-1), { label: "a price check on Gemini 3.0 Pro" });
  assert.equal((check.body.referenceImages || []).length, 1);
  assert.equal(check.body.mask, undefined);
  await openModelMenu(doc);
  const checked = shownAll(doc, "data-value").filter((e) => inPop(doc, e) && e.textContent && /Gemini 3\.0 Pro/.test(e.textContent));
  assert.ok(checked.length, "Gemini 3.0 Pro stays in the menu");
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

test("panel: a pick in All models after a layer change switched the action changes nothing, and says so", async (t) => {
  const { app, doc, ps } = await bootPanel(t);
  const ctl = app.controller;
  shownAll(doc, "data-act", "upscale")[0].click();
  await waitFor(() => ctl.state().action === "upscale", { label: "Upscale" });
  await openAllModels(doc);
  const topaz = "model_topaz-image-upscale";
  const row = await pickerRow(doc, topaz);
  const before = ctl.state().models;
  // The person clicks the Background in the Layers panel while All models is
  // open: a new layer starts on its context's first action, Make versions.
  const d = ps.doc(7);
  d.activeLayers = [d.layers[d.layers.length - 1]];
  ps.fire("set");
  await waitFor(() => ctl.state().action === "versions", { label: "the action switched to Make versions" });
  row.click();
  await waitFor(() => ctl.state().note, { label: "a note" });
  assert.equal(ctl.state().note, ctl.TEXT.pick_dropped(app.catalog.find(topaz).name));
  assert.deepEqual(ctl.state().models, before, "no action's model changed");
  // A model picked from the Model chip next clears that note.
  await openModelMenu(doc);
  const first = await waitFor(() => shownAll(doc, "data-value").filter((e) => inPop(doc, e) && e.getAttribute("data-value") !== "")[0], { label: "a model row" });
  first.click();
  assert.equal(ctl.state().note, "");
});

test("panel: All models refuses a model from another tab than the action's", async (t) => {
  const { app, doc } = await bootPanel(t);
  const ctl = app.controller;
  shownAll(doc, "data-act", "versions")[0].click();
  await waitFor(() => ctl.state().action === "versions", { label: "Make versions" });
  await openAllModels(doc);
  doc.byId("picker-tab-enhance").click();
  const topaz = "model_topaz-image-upscale";
  const row = await pickerRow(doc, topaz);
  const before = ctl.state().models;
  row.click();
  await waitFor(() => ctl.state().note, { label: "a note" });
  assert.equal(ctl.state().note, ctl.TEXT.wrong_lane(app.catalog.find(topaz).name, "Make versions"));
  assert.deepEqual(ctl.state().models, before, "Make versions keeps its model");
  // The same picker, an edit model: taken.
  await openAllModels(doc);
  doc.byId("picker-tab-edit").click();
  const qwen = "model_qwen-image-edit-2511";
  (await pickerRow(doc, qwen)).click();
  await waitFor(() => ctl.state().models.edit === qwen, { label: "Qwen Image Edit set on Make versions" });
  assert.equal(ctl.state().note, "");
});
