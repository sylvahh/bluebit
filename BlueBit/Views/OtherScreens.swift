import AppKit
import BlueBitCore
import SwiftUI

struct RootView: View {
    @Environment(Store.self) private var store

    var body: some View {
        @Bindable var store = store
        NavigationSplitView {
            List(selection: $store.section) {
                Label("Today", systemImage: "checkmark.square").tag(Store.Section.today)
                Label("Calendar", systemImage: "calendar").tag(Store.Section.calendar)
                Label("Routines", systemImage: "repeat").tag(Store.Section.routines)
                Section {
                    Label("Settings", systemImage: "slider.horizontal.3").tag(Store.Section.settings)
                }
            }
            .navigationSplitViewColumnWidth(min: 160, ideal: 180, max: 240)
        } detail: {
            switch store.section ?? .calendar {
            case .today: TodayScreen()
            case .calendar: CalendarScreen()
            case .routines: RoutinesScreen()
            case .settings: SettingsScreen()
            }
        }
        .alert("Saved data couldn’t be read", isPresented: Binding(get: { store.loadProblem != nil }, set: { if !$0 { store.loadProblem = nil } })) {
            Button("OK") { store.loadProblem = nil }
        } message: {
            Text(store.loadProblem ?? "")
        }
    }
}

struct TodayScreen: View {
    @Environment(Store.self) private var store

    var body: some View {
        ScrollView {
            NoteView(day: store.today, scope: .page)
                .id(store.today)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(P.line))
                .frame(width: 440)
                .padding(.top, 12)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity)
        }
        .background(P.window)
        .navigationTitle("Today")
    }
}

// MARK: - Routines

struct RoutinesScreen: View {
    @Environment(Store.self) private var store
    @FocusState private var focused: UUID?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text("Routines are added to each new sheet on the days you pick. Changes start with the next sheet.")
                    .foregroundStyle(P.ink2)
                    .padding(.bottom, 16)
                if store.data.routines.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("No routines yet")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(P.ink)
                        Text("Add one for anything you do on set days, like a workout on Monday, Wednesday and Friday. It will appear on those days’ sheets by itself.")
                            .foregroundStyle(P.ink2)
                            .frame(maxWidth: 460, alignment: .leading)
                        Button("New routine") { addRoutine() }
                            .padding(.top, 6)
                    }
                    .padding(.vertical, 12)
                } else {
                    Rectangle().fill(P.line).frame(height: 1)
                    ForEach(store.data.routines) { routine in
                        RoutineRow(routine: routine, focused: $focused)
                        Rectangle().fill(P.line).frame(height: 1)
                    }
                }
            }
            .font(.system(size: 13))
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: 760, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(P.window)
        .navigationTitle("Routines")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { addRoutine() } label: { Label("New routine", systemImage: "plus") }
                    .help("New routine")
            }
        }
    }

    private func addRoutine() {
        let id = store.addRoutine()
        DispatchQueue.main.async { focused = id }
    }
}

private struct RoutineRow: View {
    @Environment(Store.self) private var store
    let routine: Routine
    var focused: FocusState<UUID?>.Binding

    var body: some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 1) {
                TextField("Routine name", text: Binding(
                    get: { routine.title },
                    set: { var r = routine; r.title = $0; store.updateRoutine(r) }
                ))
                .textFieldStyle(.plain)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(P.ink)
                .focused(focused, equals: routine.id)
                Text(routine.scheduleSummary)
                    .font(.system(size: 11.5))
                    .foregroundStyle(P.ink2)
            }
            .frame(minWidth: 160, maxWidth: .infinity, alignment: .leading)

            Button {
                var r = routine
                r.stars = r.stars % 3 + 1
                store.updateRoutine(r)
            } label: {
                HStack(spacing: 1) {
                    ForEach(1...3, id: \.self) { i in
                        Image(systemName: "star.fill")
                            .font(.system(size: 9))
                            .foregroundStyle(i <= routine.stars ? P.ink2 : P.ink2.opacity(0.35))
                    }
                }
                .padding(4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Weight: click to change")
            .accessibilityLabel("Weight: \(routine.stars) of 3 stars")

            HStack(spacing: 3) {
                ForEach(0..<7, id: \.self) { i in
                    let on = routine.weekdays.contains(i)
                    Button {
                        var r = routine
                        if on { r.weekdays.remove(i) } else { r.weekdays.insert(i) }
                        store.updateRoutine(r)
                    } label: {
                        Text(Weekday.letter[i])
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(on ? P.onBlue : P.ink2)
                            .frame(width: 26, height: 26)
                            .background(RoundedRectangle(cornerRadius: 6).fill(on ? P.blue : P.hover))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Weekday.long[i])
                    .accessibilityValue(on ? "On" : "Off")
                }
            }

            Button { store.deleteRoutine(routine.id) } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(P.ink2)
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Delete routine")
            .accessibilityLabel("Delete \(routine.title)")
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 4)
    }
}

// MARK: - Settings

struct SettingsScreen: View {
    @Environment(Store.self) private var store

    var body: some View {
        Form {
            Section {
                Picker("Day ends at", selection: Binding(get: { store.data.dayEndHour }, set: { store.setDayEnd($0) })) {
                    ForEach(0...6, id: \.self) { h in
                        Text(h == 0 ? "00:00 (midnight)" : String(format: "%02d:00", h)).tag(h)
                    }
                }
                Text("Tasks you check off before this time count for the previous day.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                LabeledContent("Week starts on", value: "Monday")
            }
            Section {
                LabeledContent("Saved in") {
                    Button("Show in Finder") {
                        NSWorkspace.shared.activateFileViewerSelecting([store.fileURL])
                    }
                }
                Text(store.fileURL.path)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Settings")
    }
}
