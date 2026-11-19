import AppKit
import BlueBitCore
import SwiftUI

@main
struct BlueBitApp: App {
    @State private var store: Store

    init() {
        // `-seedDemo` fills a separate demo file with example data (for screenshots). It never touches real data.
        if CommandLine.arguments.contains("-seedDemo") {
            let url = Store.defaultFileURL.deletingLastPathComponent().appendingPathComponent("data-demo.json")
            _store = State(initialValue: Store(fileURL: url, seed: DemoSeed.make()))
        } else {
            _store = State(initialValue: Store(fileURL: Store.defaultFileURL))
        }
    }

    var body: some Scene {
        Window("Blue Bit", id: "main") {
            RootView()
                .environment(store)
                .frame(minWidth: 900, minHeight: 600)
        }
        .defaultSize(width: 1160, height: 780)
        .commands {
            CommandGroup(replacing: .newItem) {}
        }

        MenuBarExtra {
            PanelView()
                .environment(store)
        } label: {
            MenuBarLabel()
                .environment(store)
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsScreen()
                .environment(store)
                .frame(width: 460, height: 260)
        }
    }
}

private struct PanelView: View {
    @Environment(Store.self) private var store
    /// The day the menu bar note shows; nil means today. Resets to today each time the note opens.
    @State private var pickedDay: DayKey?

    var body: some View {
        let day = pickedDay ?? store.today
        NoteView(day: day, scope: .panel, onPickDay: { pickedDay = $0 })
            .id(day)
            .frame(width: 340)
            .onAppear {
                pickedDay = nil
                store.refreshDay()
            }
    }
}

private struct MenuBarLabel: View {
    @Environment(Store.self) private var store
    @Environment(\.openWindow) private var openWindow
    /// The label is the first view created at launch, so it opens the main window once per launch.
    private static var openedAtLaunch = false

    var body: some View {
        let s = store.score(store.today)
        Image(nsImage: MenuGlyph.image(score: s))
            .accessibilityLabel("Blue Bit, today \(Score.format(s)) of 10")
            .task {
                guard !Self.openedAtLaunch else { return }
                Self.openedAtLaunch = true
                openWindow(id: "main")
            }
    }
}
