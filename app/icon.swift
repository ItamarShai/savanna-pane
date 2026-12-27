// Draws the app icon: an arched window onto a savanna sunset with an acacia tree.
// Usage: swift icon.swift out.png [toolbar]
// With "toolbar", it draws the glyph instead (the arch and the tree) in clay. Safari shows a coloured
// toolbar icon as it is (a black one it tints blue whenever the extension is active); the menu bar
// uses it as a template image, so there only its shape counts.
import AppKit

let size = 1024.0
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let toolbar = CommandLine.arguments.count > 2 && CommandLine.arguments[2] == "toolbar"

func rgb(_ hex: Int, _ a: Double = 1) -> NSColor {
    NSColor(srgbRed: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, alpha: a)
}
// The brand palette (see issue #1): clay, amber, paper, ink.
let clay = rgb(0xC85A32), amber = rgb(0xE69E43), paper = rgb(0xF5ECE1), ink = rgb(0x232D37)

// A window with straight sides and a round top: x0...x1 wide, from y0 up to y1, then a half circle.
func arch(_ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double) -> NSBezierPath {
    let p = NSBezierPath()
    let r = (x1 - x0) / 2
    p.move(to: NSPoint(x: x0, y: y0))
    p.line(to: NSPoint(x: x0, y: y1))
    p.appendArc(withCenter: NSPoint(x: x0 + r, y: y1), radius: r, startAngle: 180, endAngle: 0, clockwise: true)
    p.line(to: NSPoint(x: x1, y: y0))
    p.close()
    return p
}

// The acacia: a flat, wide crown on a thin trunk that forks into branches.
func acacia(cx: Double, base: Double, height: Double, width: Double, trunk: Double, color: NSColor) {
    color.setFill(); color.setStroke()
    let fork = base + height * 0.55
    let crownY = base + height * 0.78
    let t = NSBezierPath()
    t.move(to: NSPoint(x: cx - trunk * 0.7, y: base))
    t.curve(to: NSPoint(x: cx - trunk * 0.35, y: fork), controlPoint1: NSPoint(x: cx - trunk * 0.4, y: base + height * 0.2), controlPoint2: NSPoint(x: cx - trunk * 0.35, y: fork - height * 0.2))
    t.line(to: NSPoint(x: cx + trunk * 0.35, y: fork))
    t.curve(to: NSPoint(x: cx + trunk * 0.7, y: base), controlPoint1: NSPoint(x: cx + trunk * 0.35, y: fork - height * 0.2), controlPoint2: NSPoint(x: cx + trunk * 0.4, y: base + height * 0.2))
    t.close()
    t.fill()
    let b = NSBezierPath()
    b.lineWidth = trunk * 0.45
    b.lineCapStyle = .round
    for (dx, dy) in [(-0.34, 0.95), (0.34, 0.95), (-0.14, 1.0), (0.14, 1.0)] {
        b.move(to: NSPoint(x: cx, y: fork - trunk * 0.2))
        b.line(to: NSPoint(x: cx + width * dx, y: base + height * 0.78 * dy))
    }
    b.stroke()
    // The crown: overlapping flat ovals, widest in the middle.
    for (dx, w, h, dy) in [(0.0, 1.0, 0.16, 0.0), (-0.22, 0.5, 0.17, 0.05), (0.2, 0.52, 0.17, 0.04), (0.0, 0.5, 0.15, 0.09)] {
        let ww = width * w, hh = height * h
        NSBezierPath(ovalIn: NSRect(x: cx + width * dx - ww / 2, y: crownY + height * dy - hh / 2, width: ww, height: hh)).fill()
    }
}

if toolbar {
    // The glyph: the window's outline, its inner arch, and the tree.
    clay.setStroke()
    let outer = arch(176, 848, 120, 540)
    outer.lineWidth = 76
    outer.stroke()
    NSGraphicsContext.saveGraphicsState()
    arch(214, 810, 158, 540).addClip()
    acacia(cx: 512, base: 120, height: 560, width: 560, trunk: 80, color: clay)
    NSGraphicsContext.restoreGraphicsState()
} else {
    // The tile: warm paper, a touch darker towards the bottom.
    let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
    NSGradient(starting: rgb(0xE9D9C4), ending: paper)!.draw(in: tile, angle: 90)
    rgb(0xD8C3A8).setStroke()
    tile.lineWidth = 4
    tile.stroke()

    let window = arch(196, 828, 176, 556)
    // A soft shadow so the window sits into the tile.
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = rgb(0x7A4A2A, 0.35)
    shadow.shadowBlurRadius = 18
    shadow.shadowOffset = NSSize(width: 0, height: -6)
    shadow.set()
    clay.setFill()
    window.fill()
    NSGraphicsContext.restoreGraphicsState()

    NSGraphicsContext.saveGraphicsState()
    window.addClip()
    let horizon = 372.0
    // Sky: clay at the top, through amber, to a pale glow at the horizon.
    NSGradient(colors: [rgb(0xF7CF94), amber, rgb(0xD9703A), clay], atLocations: [0, 0.3, 0.7, 1], colorSpace: .sRGB)!
        .draw(in: NSRect(x: 196, y: horizon, width: 632, height: 520), angle: 90)
    // The setting sun, and far hills.
    rgb(0xFCE6B8, 0.9).setFill()
    NSBezierPath(ovalIn: NSRect(x: 512 - 104, y: horizon - 104, width: 208, height: 208)).fill()
    let hills = NSBezierPath()
    hills.move(to: NSPoint(x: 196, y: horizon))
    hills.curve(to: NSPoint(x: 420, y: horizon + 6), controlPoint1: NSPoint(x: 260, y: horizon + 46), controlPoint2: NSPoint(x: 340, y: horizon + 40))
    hills.curve(to: NSPoint(x: 828, y: horizon), controlPoint1: NSPoint(x: 600, y: horizon - 20), controlPoint2: NSPoint(x: 720, y: horizon + 60))
    hills.close()
    rgb(0xD5824A, 0.8).setFill()
    hills.fill()
    // The ground: warm grass, darker towards the front.
    NSGradient(starting: rgb(0xB85E2E), ending: rgb(0xE5A562))!.draw(in: NSRect(x: 196, y: 176, width: 632, height: horizon - 176), angle: 90)
    // Two small trees far off, and the big one.
    acacia(cx: 300, base: horizon - 6, height: 70, width: 80, trunk: 8, color: rgb(0x8A4524, 0.8))
    acacia(cx: 735, base: horizon - 4, height: 60, width: 70, trunk: 7, color: rgb(0x8A4524, 0.8))
    acacia(cx: 512, base: 236, height: 330, width: 380, trunk: 34, color: rgb(0x5E2B17))
    // Grass tufts along the bottom.
    rgb(0x8E4220).setFill()
    for (x, h) in [(232.0, 90.0), (262, 120), (292, 80), (732, 84), (762, 124), (792, 92)] {
        let g = NSBezierPath()
        g.move(to: NSPoint(x: x - 16, y: 176))
        g.curve(to: NSPoint(x: x + 6, y: 176 + h), controlPoint1: NSPoint(x: x - 10, y: 176 + h * 0.5), controlPoint2: NSPoint(x: x - 4, y: 176 + h * 0.8))
        g.curve(to: NSPoint(x: x + 14, y: 176), controlPoint1: NSPoint(x: x + 2, y: 176 + h * 0.6), controlPoint2: NSPoint(x: x + 8, y: 176 + h * 0.3))
        g.close()
        g.fill()
    }
    // A small four-pointed star in the sky.
    let star = NSBezierPath()
    let (sx, sy, sr) = (512.0, 640.0, 34.0)
    for i in 0..<8 {
        let a = Double(i) * .pi / 4 + .pi / 2
        let r = i % 2 == 0 ? sr : sr * 0.22
        let pt = NSPoint(x: sx + cos(a) * r, y: sy + sin(a) * r)
        if i == 0 { star.move(to: pt) } else { star.line(to: pt) }
    }
    star.close()
    rgb(0xFFF4DE).setFill()
    star.fill()

    // The window's frame: the inner arch, the bars beside it, and spokes in the top band.
    paper.setStroke()
    let inner = arch(362, 662, 150, 556)
    inner.lineWidth = 22
    inner.stroke()
    let bars = NSBezierPath()
    bars.lineWidth = 20
    bars.lineCapStyle = .butt
    for y in [372.0] {
        bars.move(to: NSPoint(x: 190, y: y)); bars.line(to: NSPoint(x: 362, y: y))
        bars.move(to: NSPoint(x: 662, y: y)); bars.line(to: NSPoint(x: 834, y: y))
    }
    bars.move(to: NSPoint(x: 190, y: 556)); bars.line(to: NSPoint(x: 362, y: 556))
    bars.move(to: NSPoint(x: 662, y: 556)); bars.line(to: NSPoint(x: 834, y: 556))
    for deg in [30.0, 60, 90, 120, 150] {
        let a = deg * .pi / 180
        bars.move(to: NSPoint(x: 512 + cos(a) * 150, y: 556 + sin(a) * 150))
        bars.line(to: NSPoint(x: 512 + cos(a) * 330, y: 556 + sin(a) * 330))
    }
    bars.stroke()
    NSGraphicsContext.restoreGraphicsState()
    // The outer frame, over the clip edge.
    paper.setStroke()
    window.lineWidth = 26
    window.stroke()
    rgb(0xD8C3A8).setStroke()
    let rim = arch(178, 846, 176 - 18, 556)
    rim.lineWidth = 4
    NSGraphicsContext.saveGraphicsState()
    NSRect(x: 0, y: 176 - 13, width: 1024, height: 900).clip()
    rim.stroke()
    NSGraphicsContext.restoreGraphicsState()
}
_ = ink
NSGraphicsContext.current = nil
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
