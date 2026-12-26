"""Build Swift portability glue. Preserve the iOS decoder bodies and frozen calibration."""
from pathlib import Path
import json
import re

root = Path("ios/Sources")
out = Path("bridge")
out.mkdir(exist_ok=True)
settings = json.loads((root / "PageRectification/Resources/reader-settings.json").read_text())["natural_scene"]

# Swift's memberwise initializers require declaration order. Emit constants instead of
# linking Foundation's JSON parser (and ICU) just to read an immutable calibration.
types = (root / "NaturalSceneCore/NaturalTypes.swift").read_text()
groups = []
for section, values in settings.items():
    name = section[0].upper() + section[1:]
    body = types.split(f"public struct {name}:")[1].split("\n    }")[0]
    keys = [k for fields in re.findall("public let (.+?):", body) for k in fields.split(", ")]
    args = {re.sub("_([a-z])", lambda m: m[1].upper(), k): v for k, v in values.items()}
    assert args.keys() == set(keys)
    groups.append(section + ": .init(" + ", ".join(f"{k}: {json.dumps(args[k])}" for k in keys) + ")")
(out / "Settings.swift").write_text("let settings = NaturalSceneSettings(" + ", ".join(groups) + ")\n")

for file in [*sorted((root / "NaturalSceneCore").glob("*.swift")), root / "BrailleTranslation/ChineseBraille.swift"]:
    code = file.read_text().replace("import Foundation", "#if os(WASI)\nimport WASILibc\n#else\nimport Glibc\n#endif")
    if file.name == "NaturalTypes.swift":
        code = code[:code.index("    public static func load(")] + code[code.index("\n}\n\npublic enum SceneArm"):]
        code = code.replace("throw CocoaError(.coderInvalidValue)", "throw BridgeError.invalidTensor")
    if file.name == "ChineseBraille.swift":
        # The source release explicitly omits the optional deflated Hanzi dictionary.
        start = code.index("        guard let url = Bundle.module.url(")
        end = code.index("\n    }", start)
        code = code[:start] + "        return [:]" + code[end:]
        code = code.replace('String(decoding: cells, as: UTF32.self).replacingOccurrences(of: "⠀", with: " ")',
                            'String(decoding: cells.map { $0 == 0x2800 ? 32 : $0 }, as: UTF32.self)')
    (out / file.name).write_text(code)
