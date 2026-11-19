// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "BlueBitCore",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "BlueBitCore", targets: ["BlueBitCore"]),
    ],
    targets: [
        .target(name: "BlueBitCore"),
        .testTarget(name: "BlueBitCoreTests", dependencies: ["BlueBitCore"]),
    ]
)
