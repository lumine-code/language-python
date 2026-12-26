const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Python traceback Tree-sitter grammar", () => {
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
    await lumine.packages.activatePackage("language-log");
  });

  it("selects and highlights traceback files", async () => {
    const editor = await lumine.workspace.open("failure.pytb");
    editor.setText(
      'Traceback (most recent call last):\n  File "app.py", line 7, in <module>\nValueError: bad value\n',
    );
    await editor.languageMode.ready;

    assert.equal(editor.getGrammar().scopeName, "text.python.traceback");
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 2])
        .getScopesArray()
        .includes("keyword.control.exception.python-traceback"),
    );
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([1, 3])
        .getScopesArray()
        .includes("keyword.other.file.python-traceback"),
    );
  });
});
