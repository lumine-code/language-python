const { it } = require("node:test");
const assert = require("node:assert/strict");

it("updates property captures after typing, Backspace, undo and a call", async (t) => {
  const editor = await globalThis.grammarFixtures.open(t, "language-python", "source.python");
  editor.update({ undoGroupingInterval: 0 });
  const line = "answer = obj.VALUE";
  editor.setText(line + "\r\nnext_value = 1");
  editor.setCursorBufferPosition([0, line.length]);
  const check = async (suffix, constant, call = false) => {
    await editor.whenGrammarSettled();
    assert.equal(editor.lineTextForBufferRow(0), line + suffix);
    const [property, following] = await editor.getScopeDescriptorsForBufferPositions([
      [0, line.length - 1],
      [1, 13],
    ]);
    const scopes = property.getScopesArray();
    assert.equal(scopes.includes("constant.other.property.python"), constant);
    if (call) assert.ok(scopes.includes("support.type.constructor.python"));
    else assert.ok(scopes.includes("support.other.property.python"));
    assert.ok(following.getScopesArray().includes("constant.numeric.integer.python"));
  };
  await check("", true);
  await editor.insertText("s");
  await check("s", false);
  await editor.backspace();
  await check("", true);
  await editor.undo();
  await check("s", false);
  await editor.insertText("()");
  await check("s()", false, true);
});
