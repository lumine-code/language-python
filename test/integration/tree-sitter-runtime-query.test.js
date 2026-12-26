const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const grammarPath = require.resolve("../../grammars/python.json");

describe("Python queries against the shipped WASM grammar", () => {
  // The highlights query reads the package's highlightConstants setting.
  beforeEach(() => lumine.packages.activatePackage("language-python"));

  it("compiles complete highlights and tags", async (t) => {
    const { mode, grammar } = await globalThis.grammarFixtures.parse(
      t,
      grammarPath,
      "# comment\nVALUE = 1\n",
    );
    assert.ok(!grammar.highlightsQuery.includes("; (placeholder)"));
    for (const kind of ["highlightsQuery", "tagsQuery"]) {
      const query = await grammar.getQuery(kind);
      const captures = query.captures(mode.tree.rootNode, {
        startPosition: mode.tree.rootNode.startPosition,
        endPosition: mode.tree.rootNode.endPosition,
      });
      assert.ok(captures.length > 0, kind);
    }
  });

  it("keeps self, cls and constant captures final with matching actual core scopes", async (t) => {
    const text =
      "class Worker:\n    def work(self, cls):\n        VALUE = 1\n        return self, cls, VALUE\n";
    const { buffer, mode, grammar } = await globalThis.grammarFixtures.parse(t, grammarPath, text);
    const query = await grammar.getQuery("highlightsQuery");
    const captures = query.captures(mode.tree.rootNode, {
      startPosition: mode.tree.rootNode.startPosition,
      endPosition: mode.tree.rootNode.endPosition,
    });
    const scopes = (index) =>
      mode.scopeDescriptorForPosition(buffer.positionForCharacterIndex(index)).getScopesArray();
    for (const [word, scope] of [
      ["self", "variable.language.self.python"],
      ["cls", "variable.language.cls.python"],
      ["VALUE", "constant.other.python"],
    ]) {
      let index = -1;
      while ((index = text.indexOf(word, index + 1)) !== -1) {
        const actual = scopes(index);
        assert.ok(actual.includes(scope), word);
        const capture = captures.find(
          (item) => item.name === scope && item.node.startIndex === index,
        );
        assert.equal(capture?.setProperties?.["capture.final"], "true");
      }
    }
  });
});
