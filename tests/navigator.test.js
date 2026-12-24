// Tests for the part of site-navigator.js that needs no page: which of the
// site's cards belongs to the provider a result was opened for.
//
// site-navigator.js is one script tied to its page, so the functions under
// test are lifted out of its text by name and run on their own.
//
// Run with: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "site-navigator.js"), "utf8");

// The text of `function name(...) { ... }`, found by matching its braces.
function functionSource(name) {
  const start = SOURCE.search(new RegExp(`^ *function ${name}\\(`, "m"));
  assert.notEqual(start, -1, `site-navigator.js has no function ${name}`);

  let depth = 0;
  for (let index = SOURCE.indexOf("{", start); index < SOURCE.length; index += 1) {
    if (SOURCE[index] === "{") {
      depth += 1;
    } else if (SOURCE[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return SOURCE.slice(start, index + 1);
      }
    }
  }
  throw new Error(`function ${name} does not end`);
}

const FUNCTIONS = ["normalize", "nameWords", "matchProviderPanel"];
const navigator = vm.runInNewContext(
  [...FUNCTIONS.map(functionSource), `({ ${FUNCTIONS.join(", ")} })`].join("\n\n"),
  {},
  { filename: "site-navigator.js (functions)" }
);

// A card as the site draws it: a heading with the provider and the address.
function card(heading) {
  return {
    heading,
    querySelector: (selector) => (selector === "mat-panel-title" ? { textContent: heading } : null)
  };
}

const ADDRESS = "Διεύθυνση: ΟΔΟΣ ΔΕΙΓΜΑΤΟΣ 21, Τ.Κ.: 11528, ΑΘΗΝΑ";

test("a card that carries the provider's whole name is the provider's", () => {
  const unit = card(`Μονάδα: Κ.Υ. ΑΘΗΝΑ ${ADDRESS}`);
  const other = card(`Μονάδα: Κ.Υ. ΑΛΕΞΑΝΔΡΑΣ ${ADDRESS}`);

  assert.equal(navigator.matchProviderPanel([other, unit], "Κ.Υ. ΑΘΗΝΑ"), unit);
  // Accents and letter case do not matter.
  assert.equal(navigator.matchProviderPanel([other, unit], "κ.υ. Αθήνα"), unit);
});

test("a doctor is found although the card leaves out the father's name", () => {
  // The search names a doctor "SURNAME NAME, FATHER'S NAME"; the card does not.
  const wanted = card(`Ιατρός: ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ ${ADDRESS}`);
  const other = card(`Ιατρός: ΓΕΩΡΓΙΟΥ ΜΑΡΙΑ ${ADDRESS}`);
  const name = "ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ, ΔΗΜΗΤΡΙΟΣ";

  assert.equal(navigator.matchProviderPanel([wanted], name), wanted);
  assert.equal(navigator.matchProviderPanel([other, wanted], name), wanted);

  // The card may write the name the other way round.
  const turned = card(`Ιατρός: ΝΙΚΟΛΑΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ ${ADDRESS}`);
  assert.equal(navigator.matchProviderPanel([other, turned], name), turned);
});

test("no card is picked when the name does not single one out", () => {
  const first = card(`Ιατρός: ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ ${ADDRESS}`);
  const second = card(`Ιατρός: ΓΕΩΡΓΙΟΥ ΜΑΡΙΑ ${ADDRESS}`);
  const namesake = card("Ιατρός: ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ Διεύθυνση: ΑΛΛΗ ΟΔΟΣ 9, ΠΕΙΡΑΙΑΣ");

  // Another provider is not opened in place of the one that is missing, even
  // when it is the only card or shares a word such as the city.
  assert.equal(navigator.matchProviderPanel([second], "ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ, ΔΗΜΗΤΡΙΟΣ"), null);
  assert.equal(navigator.matchProviderPanel([first, second], "ΙΑΤΡΕΙΟ ΑΘΗΝΑ"), null);
  // Two doctors with the same name on their cards leave the choice to the user.
  assert.equal(
    navigator.matchProviderPanel([first, namesake], "ΠΑΠΑΔΟΠΟΥΛΟΣ ΝΙΚΟΛΑΟΣ, ΔΗΜΗΤΡΙΟΣ"),
    null
  );
  assert.equal(navigator.matchProviderPanel([], "Κ.Υ. ΑΘΗΝΑ"), null);
  assert.equal(navigator.matchProviderPanel([first], ""), null);
});
