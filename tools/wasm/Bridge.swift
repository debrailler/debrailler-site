// SPDX-License-Identifier: MIT
// Adapter only. SceneRegions, SceneCells, NaturalTranscript and ChineseBrailleDecoder
// come from the pinned iOS sources. A request/response boundary replaces Core ML.
enum BridgeError: Error { case invalidTensor }

private struct Request {
    let model: String
    let crop: SceneCrop
    let canvas: SceneCanvas
    let view: SceneView
    let progress: Double

    var channels: Int { model == "stage1" ? 5 : model == "factorized" ? 11 : 9 }
    var anchors: Int {
        let c = canvas
        if model == "hybrid" { return c.height / 4 * (c.width / 4) }
        return [8, 16, 32].reduce(0) { $0 + (c.height / $1) * (c.width / $1) }
    }
    var json: String {
        let c = canvas
        let v = view == .orig ? "orig" : view == .hflip ? "hflip" : "vflip"
        return """
        {"model":"\(model)","view":"\(v)","progress":\(progress),"length":\(channels * anchors),
        "crop":{"x0":\(crop.x0),"y0":\(crop.y0),"x1":\(crop.x1),"y1":\(crop.y1)},
        "canvas":{"width":\(c.width),"height":\(c.height),"resizedWidth":\(c.resizedWidth),
        "resizedHeight":\(c.resizedHeight),"padX":\(c.padX),"padY":\(c.padY),"scale":\(c.scale)}}
        """
    }
}

// Schedule the factorized windows for every crop before switching to hybrid.
// Only the sparse detections need to survive across model switches.
private final class Scene {
    let width: Int, height: Int
    var request: Request
    var primary: [SceneRegion]?
    var fallback = false
    var crops: [SceneCrop] = []
    var regions: [[SceneCell]] = []
    var arm = SceneArm.factorized
    var index = 0, tile = 0, completed = 0, total = 0
    var windows: [Range<Int>] = []
    var views: [[SceneCell]] = []
    var fused: [[SceneCell]] = []

    init(width: Int, height: Int) {
        self.width = width
        self.height = height
        let crop = SceneCrop(x0: 0, y0: 0, x1: width, y1: height)
        request = Request(model: "stage1", crop: crop,
                          canvas: .region(width: width, height: height, size: settings.stage1.imgszPx),
                          view: .orig, progress: 0)
    }

    private func regionStep(_ tensor: SceneTensor) -> String {
        let s = settings.stage1
        let detected = SceneRegions.decode(tensor, canvas: request.canvas,
                                          threshold: primary == nil ? s.confThr : s.fallbackConfThr, settings: s)
        if let primary {
            self.primary = nil
            crops = SceneRegions.crops(SceneRegions.protect(primary, fallback: detected, settings: s),
                                       width: width, height: height, settings: s)
        } else if SceneRegions.needsFallback(detected, height: height, settings: s) {
            primary = detected
            let canvas = SceneCanvas.region(width: width, height: height, size: s.fallbackImgszPx)
            request = Request(model: "stage1", crop: request.crop, canvas: canvas, view: .orig, progress: 0.15)
            return request.json
        } else {
            crops = SceneRegions.crops(detected, width: width, height: height, settings: s)
        }
        fallback = crops.isEmpty
        if fallback { crops = [SceneRegions.wholeFrameFallbackCrop(width: width, height: height)] }
        crops.removeAll { $0.width <= 0 || $0.height <= 0 }
        for c in crops {
            for a in SceneArm.allCases {
                total += SceneCells.tiles(width: c.width, height: c.height, arm: a,
                                          settings: settings.stage2).count * SceneView.allCases.count
            }
        }
        return crops.isEmpty ? finish() : nextView()
    }

    private func nextView() -> String {
        let c = crops[index]
        if windows.isEmpty {
            windows = SceneCells.tiles(width: c.width, height: c.height, arm: arm, settings: settings.stage2)
        }
        let window = windows[tile]
        let crop = SceneCrop(x0: c.x0 + window.lowerBound, y0: c.y0, x1: c.x0 + window.upperBound, y1: c.y1)
        let canvas = SceneCanvas.window(width: crop.width, height: crop.height, arm: arm)
        request = Request(model: arm == .factorized ? "factorized" : "hybrid", crop: crop, canvas: canvas,
                          view: SceneView.allCases[views.count], progress: 0.25 + 0.70 * Double(completed) / Double(total))
        return request.json
    }

    func step(_ values: [Float]) throws -> String {
        let tensor = try SceneTensor(channels: request.channels, anchors: request.anchors, values: values)
        if request.model == "stage1" { return regionStep(tensor) }

        let s = settings.stage2
        views.append(SceneCells.decodeView(tensor, arm: arm, view: request.view, canvas: request.canvas, settings: s))
        completed += 1
        guard views.count == SceneView.allCases.count else { return nextView() }
        fused.append(SceneCells.fuseViews(views, arm: arm, settings: s))
        views.removeAll()
        tile += 1
        guard tile == windows.count else { return nextView() }

        let c = crops[index]
        let stitched = SceneCells.stitch(fused, tiles: windows, width: c.width, height: c.height, settings: s)
        if arm == .factorized {
            regions.append(stitched)
        } else {
            let cells = SceneCells.ensemble(factorized: regions[index], hybrid: stitched, settings: s)
            regions[index] = cells.map { $0.offset(x: Double(c.x0), y: Double(c.y0)) }
        }
        windows.removeAll()
        fused.removeAll()
        tile = 0
        index += 1
        if index == crops.count {
            if arm == .hybrid { return finish() }
            index = 0
            arm = .hybrid
        }
        return nextView()
    }

    private func finish() -> String {
        let decoded = NaturalTranscript.decodeScene(regions, settings: settings)
        if fallback && !SceneRegions.acceptsWholeFrameFallback(cellCount: decoded.cells.count) {
            return #"{"text":"","cells":[]}"#
        }
        // NaturalTranscript emits only Unicode Braille, ASCII spaces and line feeds.
        let lines = decoded.text.split(separator: "\n", omittingEmptySubsequences: false).joined(separator: "\\n")
        let rows = zip(decoded.cells, decoded.positions).map { c, p in
            """
            {"center":[\(c.cx),\(c.cy)],"dots":\(c.mask),"score":\(c.score),"line":\(p.line),"col":\(p.col),
            "side":"recto","box":[\(c.x0),\(c.y0),\(c.x1),\(c.y1)]}
            """
        }
        return "{\"text\":\"\(lines)\",\"cells\":[\(rows.joined(separator: ","))]}"
    }
}

private var active: Scene?

// Return length-prefixed UTF-8. A NUL in a non-Braille span is valid input.
private func reply(_ value: String) -> UnsafeMutableRawPointer {
    let bytes = Array(value.utf8)
    let p = UnsafeMutableRawPointer.allocate(byteCount: 4 + bytes.count, alignment: 4)
    p.storeBytes(of: UInt32(bytes.count), as: UInt32.self)
    bytes.withUnsafeBytes { if let src = $0.baseAddress { (p + 4).copyMemory(from: src, byteCount: bytes.count) } }
    return p
}

@_cdecl("scene_begin")
public func begin(_ w: Int32, _ h: Int32) -> UnsafeMutableRawPointer {
    active = Scene(width: Int(w), height: Int(h))
    return reply(active!.request.json)
}

@_cdecl("scene_step")
public func step(_ data: UnsafePointer<Float>, _ count: Int32) -> UnsafeMutableRawPointer? {
    guard let active, let next = try? active.step(Array(UnsafeBufferPointer(start: data, count: Int(count)))) else { return nil }
    return reply(next)
}

@_cdecl("scene_end")
public func end() { active = nil }

@_cdecl("allocate")
public func allocate(_ count: Int32) -> UnsafeMutableRawPointer {
    UnsafeMutableRawPointer.allocate(byteCount: max(1, Int(count)), alignment: 4)
}

@_cdecl("release")
public func release(_ data: UnsafeMutableRawPointer) { data.deallocate() }

@_cdecl("chinese")
public func chinese(_ data: UnsafePointer<UInt8>, _ count: Int32, _ mode: Int32) -> UnsafeMutableRawPointer? {
    let text = String(decoding: UnsafeBufferPointer(start: data, count: Int(count)), as: UTF8.self)
    let scheme: ChineseBrailleScheme = mode & 1 == 0 ? .current : .twoCell
    if mode & 4 != 0 { return reply(String(ChineseBrailleDecoder.suggestionConfidence(text, scheme: scheme))) }
    guard let result = try? ChineseBrailleDecoder.translate(text, scheme: scheme,
                                                           output: mode & 2 == 0 ? .pinyin : .simplified) else { return nil }
    return reply(result)
}
