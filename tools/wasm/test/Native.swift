// Compare the browser bridge against the native iOS algorithms on Linux.
import Foundation

extension Bundle {
    static var module: Bundle { Bundle.main }
}

let settings = try! NaturalSceneSettings.load(
    json: Data(contentsOf: URL(fileURLWithPath: "ios/Sources/PageRectification/Resources/reader-settings.json")))

@main
struct Native {
    static func main() async throws {
        let input = FileHandle.standardInput.readDataToEndOfFile()
        if CommandLine.arguments.count == 1 {
            var output: [String] = []
            for item in try JSONDecoder().decode([[String]].self, from: input) {
                let table = BrailleTable(rawValue: item[0])!
                output.append(try await BrailleTranslator.shared.translate(item[1], using: table))
            }
            FileHandle.standardOutput.write(try JSONEncoder().encode(output))
            return
        }

        // Replay the exact FP32 model responses used by readSigns.
        var next = begin(Int32(CommandLine.arguments[1])!, Int32(CommandLine.arguments[2])!)
        var offset = 0
        while true {
            let count = next.load(as: UInt32.self)
            let json = Data(bytes: next+4, count: Int(count))
            release(next)
            let item = try JSONSerialization.jsonObject(with: json) as! [String:Any]
            guard let length = item["length"] as? Int else {
                precondition(offset == input.count)
                FileHandle.standardOutput.write(json)
                break
            }
            precondition(offset + length*4 <= input.count)
            next = input.withUnsafeBytes { bytes in
                step(bytes.bindMemory(to: Float.self).baseAddress! + offset/4, Int32(length))!
            }
            offset += length*4
        }
        end()
    }
}
