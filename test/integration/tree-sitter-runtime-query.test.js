const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("module");
const path = require("path");
const { TextBuffer } = require("lumine");

describe("Python queries against the shipped WASM grammar", () => {
  let buffers, registries, grammars, factory, Registry, Mode, config, grammarPath;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
    const active = lumine.grammars.grammarForScopeName("source.python");
    factory = active.constructor;
    const coreModule = Object.values(require.cache).find((entry) => entry.exports === factory);
    const requireCore = createRequire(coreModule.filename);
    Registry = requireCore("./grammar-registry");
    Mode = requireCore("./tree-sitter-language-mode");
    grammarPath = path.join(__dirname, "../..", "grammars", "python.json");
    config = requireCore("@lumine-code/season").readFileSync(grammarPath);
    buffers = [];
    registries = [];
    grammars = [];
  });

  afterEach(() => {
    for (const buffer of buffers) buffer.destroy();
    for (const grammar of grammars) grammar.deactivate();
    for (const registry of registries) registry.clear();
  });

  async function parse(text) {
    const registry = new Registry({ config: lumine.config });
    registries.push(registry);
    const grammar = new factory(registry, grammarPath, {
      ...config,
      scopeName: "source.python.query-control",
    });
    grammars.push(grammar);
    registry.addGrammar(grammar);
    const buffer = new TextBuffer({ text });
    buffers.push(buffer);
    const mode = new Mode({ buffer, grammar, grammars: registry, config: lumine.config });
    buffer.setLanguageMode(mode);
    await mode.ready;
    await mode.atGrammarSettlement();
    return { buffer, mode, grammar };
  }

  it("compiles complete highlights and tags", async () => {
    const { mode, grammar } = await parse("# comment\nVALUE = 1\n");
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

  it("keeps self, cls and constant captures final with matching actual core scopes", async () => {
    const text =
      "class Worker:\n    def work(self, cls):\n        VALUE = 1\n        return self, cls, VALUE\n";
    const { buffer, mode, grammar } = await parse(text);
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
