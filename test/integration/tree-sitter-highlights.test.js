const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Point } = require("lumine");
const fs = require("fs");
const path = require("path");

const highlightsPath = path.join(__dirname, "../..", "grammars", "python-highlights.scm");

const CTYPES_FIXTURE_ROWS = 12462;
const CTYPES_FIXTURE_COMMENT_ROWS = 9163;
const CTYPES_FIELDS_PER_CLASS = 96;

function expectRawCaptureBudget(captures, scopeLimit, stringCount) {
  const prefixes = captures.filter(({ name }) => name === "_IGNORE_.stringStart");
  // Native classification now inspects one tiny opening token per string.
  // Account for that exact cost while retaining the previous scope limits.
  assert.equal(prefixes.length, stringCount);
  assert.equal(new Set(prefixes.map(({ node }) => node.id)).size, stringCount);
  assert.equal(
    prefixes.every(
      ({ node }) => node.type === "string_start" && node.endIndex - node.startIndex === 1,
    ),
    true,
  );
  assert.ok(captures.length - prefixes.length <= scopeLimit);
}

function buildCtypesFixture() {
  const lines = ["from ctypes import Structure, c_int"];
  let fieldIndex = 0;
  let classIndex = 0;

  while (fieldIndex < CTYPES_FIXTURE_COMMENT_ROWS) {
    const fieldCount = Math.min(CTYPES_FIELDS_PER_CLASS, CTYPES_FIXTURE_COMMENT_ROWS - fieldIndex);
    lines.push(`class C${classIndex}(Structure):`);
    lines.push("  _fields_ = [");
    for (let memberIndex = 0; memberIndex < fieldCount; memberIndex++, fieldIndex++) {
      lines.push(
        `    ("member_${classIndex}_${memberIndex}", c_int),  # generated ctypes field ${fieldIndex}`,
      );
    }
    lines.push("  ]");
    lines.push(`instance_${classIndex} = C${classIndex}()`);
    classIndex++;
  }

  while (lines.length < CTYPES_FIXTURE_ROWS) {
    lines.push(`PADDING_${String(lines.length).padStart(5, "0")} = 0`);
  }
  return lines.join("\r\n");
}

describe("Python Tree-sitter highlights", () => {
  let editor;
  let languageMode;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
  });

  afterEach(() => editor?.destroy());

  async function setUp(text) {
    editor = await lumine.workspace.open("highlights.py");
    editor.setText(text);
    languageMode = editor.getBuffer().languageMode;
    await languageMode.ready;
  }

  function columnFor(row, text, occurrence = 0) {
    const line = editor.lineTextForBufferRow(row);
    let column = -1;
    for (let i = 0; i <= occurrence; i++) column = line.indexOf(text, column + 1);
    assert.notEqual(column, -1);
    return column;
  }

  function scopesAt(row, text, occurrence = 0) {
    return editor
      .scopeDescriptorForBufferPosition([row, columnFor(row, text, occurrence)])
      .getScopesArray();
  }

  async function rawCaptures(startRow, endRow) {
    const options =
      startRow == null
        ? undefined
        : {
            startPosition: new Point(startRow, 0),
            endPosition: new Point(endRow, 0),
          };
    const capturesQuery = await editor.getGrammar().getQuery("highlightsQuery");
    const queryRoot = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    return capturesQuery.captures(queryRoot, options);
  }

  it("keeps unbounded containers leaf-rooted", () => {
    const querySource = fs.readFileSync(highlightsPath, "utf8");
    assert.doesNotMatch(
      querySource,
      /\((?:argument_list|dictionary|list|parameters|subscript|tuple|type_parameter)\s*\n\s*(?:"|\(pair)/,
    );
    assert.ok(querySource.includes("(#is? test.childOfType argument_list)"));
    assert.ok(querySource.includes("(#is? test.childOfType dictionary)"));
    assert.ok(!querySource.includes("(string_content (escape_sequence)"));
    assert.ok(querySource.includes("(#is? test.childOfType string_content)"));
    assert.doesNotMatch(querySource, /#match\? @string\.quoted/);
    assert.ok(querySource.includes("(string . (string_start) @_IGNORE_.stringStart)"));
  });

  it("keeps string delimiters, prefixes, interpolations, and incomplete strings scoped", async () => {
    await setUp(`plain = "value"
raw = r'value'
formatted = f"""value {plain}"""
unfinished = """value`);

    assert.ok(scopesAt(0, '"', 0).includes("punctuation.definition.string.begin.python"));
    assert.ok(scopesAt(0, '"', 1).includes("punctuation.definition.string.end.python"));
    assert.ok(scopesAt(1, "r'").includes("storage.type.string.python"));
    assert.ok(scopesAt(1, "'", 0).includes("punctuation.definition.string.begin.python"));
    assert.ok(scopesAt(1, "'", 1).includes("punctuation.definition.string.end.python"));
    assert.ok(scopesAt(2, '"""', 0).includes("punctuation.definition.string.begin.python"));
    assert.ok(scopesAt(2, "{").includes("punctuation.section.embedded.begin.python"));
    assert.ok(scopesAt(2, "}").includes("punctuation.section.embedded.end.python"));
    assert.ok(scopesAt(2, '"""', 1).includes("punctuation.definition.string.end.python"));
    assert.ok(scopesAt(3, '"""').includes("punctuation.definition.string.begin.python"));
  });

  it("classifies large string bodies from their opening token", async () => {
    const cases = [
      ['"', "double.single-line"],
      ['b"', "double.single-line"],
      ['f"', "double.single-line.format"],
      ["'", "single.single-line"],
      ["u'", "single.single-line"],
      ["fr'", "single.single-line.format"],
      ['"""', "triple.block"],
      ['r"""', "triple.block.format"],
      ['f"""', "triple.block.format"],
    ];
    const body = "x".repeat(70000);
    await setUp(
      cases.map(([start]) => `value = ${start}${body}${start.replace(/^[a-z]+/, "")}`).join("\n"),
    );
    for (let row = 0; row < cases.length; row++) {
      assert.ok(scopesAt(row, "x").includes(`string.quoted.${cases[row][1]}.python`));
    }
  });

  it("restricts special function scopes to callees and names", async () => {
    await setUp(`__len__(value)
obj.__len__(value)
wrapper(__len__)
len(value)
wrapper(len)
exec(value)
wrapper(exec)
def __len__(self):
  return 0
def ordinary(value):
  return ordinary(value)`);

    assert.ok(scopesAt(0, "__len__").includes("support.function.magic.python"));
    assert.ok(scopesAt(1, "__len__").includes("support.function.magic.python"));
    assert.ok(!scopesAt(2, "__len__").includes("support.function.magic.python"));
    assert.ok(scopesAt(3, "len").includes("support.function.builtin.python"));
    assert.ok(!scopesAt(4, "len").includes("support.function.builtin.python"));
    assert.ok(scopesAt(7, "__len__").includes("entity.name.function.magic.python"));
    assert.ok(scopesAt(9, "ordinary").includes("entity.name.function.python"));
    assert.ok(scopesAt(10, "ordinary").includes("support.other.function.python"));

    const resolvedCaptures = (await rawCaptures()).filter(
      (capture) =>
        capture.name === "support.function.builtin.python" && capture.node.text === "exec",
    );
    assert.deepEqual(
      resolvedCaptures.map((capture) => capture.node.startPosition.row),
      [5],
    );
  });

  it("recognizes single-letter and numbered constructor calls", async () => {
    await setUp(`r1 = R([1, 25e-3, 250e-3])
r2 = shapes.R([1, 20e-3, 125e-3])
R2()
shapes.R2()
Reinforcement()
shapes.Reinforcement()
consume(R)
shapes.R
R = 1
r()`);

    for (const [row, word] of [
      [0, "R"],
      [1, "R"],
      [2, "R2"],
      [3, "R2"],
      [4, "Reinforcement"],
      [5, "Reinforcement"],
    ]) {
      const scopes = scopesAt(row, word);
      assert.ok(scopes.includes("support.type.constructor.python"), `${row}/${word}`);
      assert.ok(!scopes.includes("constant.other.python"), `${row}/${word}`);
    }
    assert.ok(scopesAt(6, "R").includes("constant.other.python"));
    assert.ok(scopesAt(7, "R").includes("constant.other.property.python"));
    assert.ok(scopesAt(8, "R").includes("constant.other.python"));
    for (const row of [6, 7, 8]) {
      assert.ok(!scopesAt(row, "R").includes("support.type.constructor.python"));
    }
    assert.ok(scopesAt(9, "r").includes("support.other.function.python"));
    assert.ok(!scopesAt(9, "r").includes("support.type.constructor.python"));
  });

  it("keeps uppercase attributes distinct from standalone constants", async () => {
    await setUp(`trd.varsto('popA', sP.A)
sP.value
sP.A.B
sP.A = 1
A = 1
consume(A)
CONST.A
sP.A()`);

    for (const [row, word] of [
      [0, "A)"],
      [2, "A"],
      [2, "B"],
      [3, "A"],
      [6, "A"],
    ]) {
      const scopes = scopesAt(row, word);
      assert.ok(scopes.includes("support.other.property.python"), `${row}/${word}`);
      assert.ok(scopes.includes("constant.other.property.python"), `${row}/${word}`);
      assert.ok(!scopes.includes("constant.other.python"), `${row}/${word}`);
    }
    assert.ok(scopesAt(1, "value").includes("support.other.property.python"));
    assert.ok(!scopesAt(1, "value").includes("constant.other.property.python"));
    for (const [row, word] of [
      [4, "A"],
      [5, "A"],
      [6, "CONST"],
    ]) {
      assert.ok(scopesAt(row, word).includes("constant.other.python"));
      assert.ok(!scopesAt(row, word).includes("constant.other.property.python"));
    }
    assert.ok(scopesAt(7, "A").includes("support.type.constructor.python"));
    assert.ok(!scopesAt(7, "A").includes("constant.other.python"));
    assert.ok(!scopesAt(7, "A").includes("constant.other.property.python"));
  });

  it("scopes complete type expressions in fields, unions, aliases and signatures", async () => {
    await setUp(`class Result:
    point_idxs: IntArray | None
    coordinates: FloatArray | None
    displacements_total: FloatArray | None = None
    families: dict[str, FamilyResult]
    nested: dict[str, IntArray | FloatArray]
    metadata: Annotated[FloatArray | None, "array", 1]
    def convert(self, values: IntArray | None) -> FloatArray | None:
        local: IntArray | FloatArray = values
        return values
type ResultBuffer = IntArray | FloatArray
combined = left | right`);

    for (const [row, words] of [
      [1, ["IntArray"]],
      [2, ["FloatArray"]],
      [3, ["FloatArray"]],
      [4, ["str", "FamilyResult"]],
      [5, ["IntArray", "FloatArray"]],
      [6, ["FloatArray"]],
      [7, ["IntArray", "FloatArray"]],
      [8, ["IntArray", "FloatArray"]],
      [10, ["IntArray", "FloatArray"]],
    ]) {
      for (const word of words) {
        assert.ok(scopesAt(row, word).includes("support.storage.type.python"), `${row}/${word}`);
      }
    }
    assert.ok(scopesAt(3, "None", 0).includes("constant.builtin.none.python"));
    assert.ok(scopesAt(3, "None", 1).includes("constant.builtin.none.python"));
    assert.ok(!scopesAt(3, "None", 1).includes("support.storage.type.python"));
    assert.ok(scopesAt(4, "dict").includes("support.storage.type.generic.python"));
    assert.ok(scopesAt(6, '"array"').includes("string.quoted.double.single-line.python"));
    assert.ok(scopesAt(6, "1").includes("constant.numeric.integer.python"));
    assert.ok(scopesAt(7, "values").includes("variable.parameter.function.python"));
    for (const [row, word] of [
      [1, "point_idxs"],
      [3, "displacements_total"],
      [7, "values"],
      [8, "values"],
      [9, "values"],
      [11, "left"],
      [11, "right"],
    ]) {
      assert.ok(!scopesAt(row, word).includes("support.storage.type.python"), `${row}/${word}`);
    }
    assert.ok(scopesAt(11, "|").includes("keyword.operator.bitwise.python"));
  });

  it("keeps raw capture counts bounded for a large CRLF ctypes fixture", async () => {
    const fixture = buildCtypesFixture();
    assert.equal(fixture.split("\r\n").length, CTYPES_FIXTURE_ROWS);
    assert.equal(fixture.match(/# generated ctypes field/g).length, CTYPES_FIXTURE_COMMENT_ROWS);
    await setUp(fixture);

    const fullCaptures = await rawCaptures();
    const viewportCaptures = await rawCaptures(3, 76);
    const tileCaptures = await rawCaptures(3, 9);

    // The renderer never asks for the full file. Leaf-rooted candidates make
    // that diagnostic count larger, but keep tile cost independent of a
    // collection that began thousands of rows before the viewport.
    assert.ok(fullCaptures.length > CTYPES_FIXTURE_ROWS);
    expectRawCaptureBudget(fullCaptures, 220000, CTYPES_FIXTURE_COMMENT_ROWS);
    expectRawCaptureBudget(viewportCaptures, 1650, 73);
    expectRawCaptureBudget(tileCaptures, 140, 6);
  });

  it("keeps tile query work bounded inside a large dictionary parent", async () => {
    const lines = ["mapping = {"];
    for (let index = 0; index < 6000; index++) lines.push(`  "key_${index}": ${index},`);
    lines.push("}");
    await setUp(lines.join("\r\n"));

    expectRawCaptureBudget(await rawCaptures(3000, 3006), 64, 6);
  });

  it("keeps escapes local inside a large triple-quoted string", async () => {
    const lines = ['value = """'];
    for (let index = 0; index < 6000; index++) lines.push(`  \\nvalue_${index}`);
    lines.push('"""');
    await setUp(lines.join("\r\n"));

    assert.ok(scopesAt(3000, "\\n").includes("constant.character.escape.python"));
    const captures = (await rawCaptures(3000, 3006)).filter(
      ({ name }) => name === "constant.character.escape.python",
    );
    assert.equal(captures.length, 6);
    assert.equal(
      captures.every(({ node }) => node.startPosition.row >= 3000 && node.startPosition.row < 3006),
      true,
    );
  });
});
