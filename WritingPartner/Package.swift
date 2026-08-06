// swift-tools-version: 6.0
// A native macOS SwiftUI writing app that talks to the writing-partner backend
// (core/src/server.mjs) over localhost. Same agent, same behavior — a dedicated
// writing surface instead of the browser extension.
import PackageDescription

let package = Package(
    name: "WritingPartner",
    platforms: [
        .macOS(.v14)
    ],
    targets: [
        .executableTarget(
            name: "WritingPartner",
            path: "Sources/WritingPartner"
        )
    ]
)
