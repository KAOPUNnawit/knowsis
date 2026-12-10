// Render every page of a PDF to JPEG, named by its page number: 001.jpg, 002.jpg, ...
//
// usage: swift tools/render_pages.swift <lecture.pdf> <out folder> [width in px, default 1600]
//
// Draws into a context sized in pixels, so a Retina display cannot double the output,
// and fills it white first, so a transparent page never turns black.
import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 3, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
    FileHandle.standardError.write("usage: swift render_pages.swift <pdf> <out folder> [width px]\n".data(using: .utf8)!)
    exit(1)
}
let width = args.count > 3 ? CGFloat(Double(args[3]) ?? 1600) : 1600
try FileManager.default.createDirectory(atPath: args[2], withIntermediateDirectories: true)

for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    let box = page.bounds(for: .mediaBox)
    let scale = width / box.width
    let w = Int((box.width * scale).rounded()), h = Int((box.height * scale).rounded())
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { continue }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scale, y: scale)
    ctx.translateBy(x: -box.origin.x, y: -box.origin.y)
    page.draw(with: .mediaBox, to: ctx)
    guard let image = ctx.makeImage() else { continue }
    let url = URL(fileURLWithPath: args[2]).appendingPathComponent(String(format: "%03d.jpg", i + 1))
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { continue }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    CGImageDestinationFinalize(dest)
    print("\(url.lastPathComponent) \(w)x\(h)")
}
