const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Point } = require("lumine");

describe("Python Tree-sitter punctuation", () => {
  let editor;
  let languageMode;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
    editor = await lumine.workspace.open("punctuation.py");
    editor.setText(`def function(a, b):
  function(a, b)
  tuple_value = (a, b)
  dictionary = {key: a, other: b}
  list_value = [a, b]
  item = obj[0]
  destructured_a, destructured_b = tuple_value
  lambda_value = lambda a, b: (a, b)

class Container[T]:
  pass

comprehension = {key: value for key in values}`);
    languageMode = editor.getBuffer().languageMode;
    await languageMode.ready;
  });

  afterEach(() => editor.destroy());

  function scopesAt(row, text, occurrence = 0) {
    const line = editor.lineTextForBufferRow(row);
    let column = -1;
    for (let i = 0; i <= occurrence; i++) column = line.indexOf(text, column + 1);
    assert.notEqual(column, -1);
    return editor.scopeDescriptorForBufferPosition([row, column]).getScopesArray();
  }

  async function capturesForRows(startRow, endRow) {
    const capturesQuery = await editor.getGrammar().getQuery("highlightsQuery");
    const queryRoot = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    return capturesQuery.captures(queryRoot, {
      startPosition: new Point(startRow, 0),
      endPosition: new Point(endRow, 0),
    });
  }

  it("scopes the complete container punctuation matrix", () => {
    assert.ok(
      scopesAt(0, "(").includes("punctuation.definition.parameters.begin.bracket.round.python"),
    );
    assert.ok(scopesAt(0, ",").includes("punctuation.separator.parameters.comma.python"));
    assert.ok(
      scopesAt(0, ")").includes("punctuation.definition.parameters.end.bracket.round.python"),
    );
    assert.ok(
      scopesAt(1, "(").includes("punctuation.definition.arguments.begin.bracket.round.python"),
    );
    assert.ok(scopesAt(1, ",").includes("punctuation.separator.arguments.comma.python"));
    assert.ok(
      scopesAt(1, ")").includes("punctuation.definition.arguments.end.bracket.round.python"),
    );
    assert.ok(scopesAt(2, "(").includes("punctuation.definition.tuple.begin.bracket.round.python"));
    assert.ok(scopesAt(2, ",").includes("punctuation.separator.tuple.comma.python"));
    assert.ok(scopesAt(2, ")").includes("punctuation.definition.tuple.end.bracket.round.python"));
    assert.ok(
      scopesAt(3, "{").includes("punctuation.definition.dictionary.begin.bracket.curly.python"),
    );
    assert.ok(scopesAt(3, ":").includes("punctuation.separator.key-value.python"));
    assert.ok(scopesAt(3, ",").includes("punctuation.separator.dictionary.comma.python"));
    assert.ok(
      scopesAt(3, "}").includes("punctuation.definition.dictionary.end.bracket.curly.python"),
    );
    assert.ok(scopesAt(4, "[").includes("punctuation.definition.list.begin.bracket.square.python"));
    assert.ok(scopesAt(4, "]").includes("punctuation.definition.list.end.bracket.square.python"));
    assert.ok(
      scopesAt(5, "[").includes("punctuation.definition.subscript.begin.bracket.square.python"),
    );
    assert.ok(
      scopesAt(5, "]").includes("punctuation.definition.subscript.end.bracket.square.python"),
    );
    assert.ok(scopesAt(6, ",").includes("punctuation.separator.destructuring.comma.python"));
    assert.ok(scopesAt(7, ",", 0).includes("punctuation.separator.parameters.comma.python"));
    assert.ok(scopesAt(7, ",", 1).includes("punctuation.separator.tuple.comma.python"));
    assert.ok(scopesAt(9, "[").includes("punctuation.definition.list.begin.bracket.square.python"));
    assert.ok(scopesAt(9, "]").includes("punctuation.definition.list.end.bracket.square.python"));
    assert.ok(!scopesAt(12, "key").includes("entity.other.attribute-name.python"));
    assert.ok(!scopesAt(12, ":").includes("punctuation.separator.key-value.python"));
  });

  it("returns only local punctuation when a multiline parent starts before the query range", async () => {
    editor.setText(`def function(
  first,
  second,
):
  return function(
    first,
    second,
  )

mapping = {
  "first": 1,
  "second": 2,
}`);
    await languageMode.atTransactionEnd();

    const parameterCaptures = await capturesForRows(2, 4);
    const parameterPunctuation = parameterCaptures.filter(
      (capture) => capture.name.startsWith("punctuation.") && capture.name.includes(".parameters."),
    );
    assert.equal(
      parameterPunctuation.every(
        (capture) => capture.node.startPosition.row >= 2 && capture.node.startPosition.row < 4,
      ),
      true,
    );
    assert.equal(
      parameterPunctuation.some(
        (capture) =>
          capture.name === "punctuation.separator.parameters.comma.python" &&
          capture.node.startPosition.row === 2,
      ),
      true,
    );
    assert.equal(
      parameterPunctuation.some(
        (capture) =>
          capture.name === "punctuation.definition.parameters.end.bracket.round.python" &&
          capture.node.startPosition.row === 3,
      ),
      true,
    );

    const argumentCaptures = await capturesForRows(6, 8);
    const argumentPunctuation = argumentCaptures.filter(
      (capture) => capture.name.startsWith("punctuation.") && capture.name.includes(".arguments."),
    );
    assert.equal(
      argumentPunctuation.every(
        (capture) => capture.node.startPosition.row >= 6 && capture.node.startPosition.row < 8,
      ),
      true,
    );
    assert.equal(
      argumentPunctuation.some(
        (capture) =>
          capture.name === "punctuation.separator.arguments.comma.python" &&
          capture.node.startPosition.row === 6,
      ),
      true,
    );
    assert.equal(
      argumentPunctuation.some(
        (capture) =>
          capture.name === "punctuation.definition.arguments.end.bracket.round.python" &&
          capture.node.startPosition.row === 7,
      ),
      true,
    );

    const dictionaryCaptures = await capturesForRows(11, 13);
    const dictionaryPunctuation = dictionaryCaptures.filter(
      (capture) => capture.name.includes(".dictionary.") || capture.name.includes(".key-value."),
    );
    assert.equal(
      dictionaryPunctuation.every(
        (capture) => capture.node.startPosition.row >= 11 && capture.node.startPosition.row < 13,
      ),
      true,
    );
    assert.equal(
      dictionaryPunctuation.some(
        (capture) =>
          capture.name === "punctuation.separator.key-value.python" &&
          capture.node.startPosition.row === 11,
      ),
      true,
    );
    assert.equal(
      dictionaryPunctuation.some(
        (capture) =>
          capture.name === "punctuation.definition.dictionary.end.bracket.curly.python" &&
          capture.node.startPosition.row === 12,
      ),
      true,
    );
  });
});
