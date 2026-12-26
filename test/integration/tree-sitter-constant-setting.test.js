const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const CONFIG_KEY = "language-python.highlightConstants";

describe("Python Tree-sitter constant highlighting setting", () => {
  let editor;
  let languageMode;
  let originalValue;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
    originalValue = lumine.config.get(CONFIG_KEY);
    lumine.config.set(CONFIG_KEY, true);
  });

  afterEach(() => {
    editor?.destroy();
    lumine.config.set(CONFIG_KEY, originalValue);
  });

  async function setUp(text) {
    editor = await lumine.workspace.open("constant-setting.py");
    editor.setText(text);
    languageMode = editor.getBuffer().languageMode;
    await languageMode.ready;
    await languageMode.atGrammarSettlement();
  }

  function scopesAt(row, text, occurrence = 0) {
    const line = editor.lineTextForBufferRow(row);
    let column = -1;
    for (let i = 0; i <= occurrence; i++) column = line.indexOf(text, column + 1);
    assert.notEqual(column, -1, `${row}/${text}/${occurrence}`);
    return editor.scopeDescriptorForBufferPosition([row, column]).getScopesArray();
  }

  function expectNoHeuristicConstant(row, text, occurrence = 0) {
    const scopes = scopesAt(row, text, occurrence);
    const context = `${row}/${text}/${occurrence}`;
    assert.ok(!scopes.includes("constant.other.python"), context);
    assert.ok(!scopes.includes("constant.other.property.python"), context);
    return scopes;
  }

  it("enables heuristic constant scopes by default", async () => {
    assert.partialDeepStrictEqual(lumine.config.getSchema(CONFIG_KEY), {
      type: "boolean",
      default: true,
    });
    lumine.config.unset(CONFIG_KEY);
    assert.equal(lumine.config.get(CONFIG_KEY), true);
    await setUp(`CONST = VALUE
consume(CONST)
obj.CONST`);

    assert.ok(scopesAt(0, "CONST").includes("constant.other.python"));
    assert.ok(scopesAt(0, "VALUE").includes("constant.other.python"));
    assert.ok(scopesAt(1, "CONST").includes("constant.other.python"));
    assert.ok(scopesAt(2, "CONST").includes("constant.other.property.python"));
  });

  it("removes uppercase constant scopes while preserving identifier roles and ordinary assignment scopes", async () => {
    lumine.config.set(CONFIG_KEY, false);
    await setUp(`CONST = 1
value = 2
consume(CONST)
obj.CONST
obj.value
class C:
    def P(UPPER: TYPE = DEFAULT):
        return UPPER
class Derived(BASE): pass
A()
obj.A()
callback = lambda PARAM=DEFAULT: PARAM
consume(KEY=VALUE)`);

    for (const [row, text, scope] of [
      [0, "CONST", "variable.other.assignment.python"],
      [3, "CONST", "support.other.property.python"],
      [5, "C", "entity.name.type.class.python"],
      [6, "P(", "entity.name.function.python"],
      [6, "UPPER", "variable.parameter.function.python"],
      [6, "TYPE", "support.storage.type.python"],
      [8, "BASE", "entity.other.inherited-class.python"],
      [9, "A", "support.type.constructor.python"],
      [10, "A", "support.type.constructor.python"],
      [11, "PARAM", "variable.parameter.function.lambda.python"],
      [12, "KEY", "variable.parameter.function.python"],
    ]) {
      assert.ok(expectNoHeuristicConstant(row, text).includes(scope), `${row}/${text}`);
    }
    for (const [row, text] of [
      [2, "CONST"],
      [6, "DEFAULT"],
      [7, "UPPER"],
      [11, "DEFAULT"],
      [12, "VALUE"],
    ]) {
      expectNoHeuristicConstant(row, text);
    }
    assert.deepEqual(scopesAt(0, "CONST"), scopesAt(1, "value"));
    assert.deepEqual(scopesAt(3, "CONST"), scopesAt(4, "value"));
  });

  it("keeps builtin constants, numbers, and strings highlighted when heuristic constant highlighting is disabled", async () => {
    lumine.config.set(CONFIG_KEY, false);
    await setUp(
      `values = [None, True, False, Ellipsis, NotImplemented, 123, 4.5, "double", 'single']`,
    );

    for (const [text, scope] of [
      ["None", "constant.builtin.none.python"],
      ["True", "constant.builtin.true.python"],
      ["False", "constant.builtin.false.python"],
      ["Ellipsis", "constant.language.ellipsis.python"],
      ["NotImplemented", "constant.language.not-implemented.python"],
      ["123", "constant.numeric.integer.python"],
      ["4.5", "constant.numeric.float.python"],
      ['"double"', "string.quoted.double.single-line.python"],
      ["'single'", "string.quoted.single.single-line.python"],
    ]) {
      assert.ok(expectNoHeuristicConstant(0, text).includes(scope), text);
    }
  });

  it("updates the same positions in an open editor when the setting changes from true to false and back", async () => {
    const text = "CONST = VALUE\nobj.CONST";
    await setUp(text);

    for (const [row, scope, fallbackScope] of [
      [0, "constant.other.python", "variable.other.assignment.python"],
      [1, "constant.other.property.python", "support.other.property.python"],
    ]) {
      lumine.config.set(CONFIG_KEY, true);
      await languageMode.atGrammarSettlement();
      assert.ok(scopesAt(row, "CONST").includes(scope), `${row}/enabled`);

      lumine.config.set(CONFIG_KEY, false);
      await languageMode.atGrammarSettlement();
      assert.ok(expectNoHeuristicConstant(row, "CONST").includes(fallbackScope), `${row}/disabled`);

      lumine.config.set(CONFIG_KEY, true);
      await languageMode.atGrammarSettlement();
      assert.ok(scopesAt(row, "CONST").includes(scope), `${row}/reenabled`);
    }
    assert.equal(editor.getText(), text);
    assert.equal(editor.getBuffer().languageMode, languageMode);
  });
});
