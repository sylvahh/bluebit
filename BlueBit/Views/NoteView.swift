import BlueBitCore
import SwiftUI

enum NoteScope { case panel, page, inspector }

private enum NoteFocus: Hashable {
    case row(UUID)
    case add
}

/// A day's sheet as a ruled note: centered day title, plain tasks on rule lines,
/// small checkbox on the right, and the next empty line for writing a task.
struct NoteView: View {
    @Environment(Store.self) private var store
    @Environment(\.openWindow) private var openWindow
    let day: DayKey
    let scope: NoteScope
    /// In the menu bar note: switches the note to another day (nil = back to today).
    var onPickDay: ((DayKey?) -> Void)? = nil

    @FocusState private var focus: NoteFocus?
    @State private var draft = ""
    @State private var showPicker = false

    private var isToday: Bool { day == store.today }
    private var isPast: Bool { day < store.today }
    private var isFuture: Bool { day > store.today }

    var body: some View {
        let sheet = store.sheet(day)
        let tasks = sheet?.tasks ?? []
        VStack(spacing: 0) {
            header(sheet)
            if showPicker, let onPickDay {
                MiniMonthPicker(selected: day) { picked in
                    showPicker = false
                    onPickDay(picked == store.today ? nil : picked)
                }
                .padding(.bottom, 12)
                .transition(.opacity)
            }
            if isToday, let tray = sheet?.tray, !tray.tasks.isEmpty {
                TrayView(tray: tray, today: store.today)
                    .padding(.bottom, 14)
            }
            rows(tasks)
            addLine
            after(tasks)
        }
        .padding(EdgeInsets(top: 18, leading: 22, bottom: 16, trailing: 22))
        .frame(maxWidth: .infinity)
        .background(P.paper)
        .foregroundStyle(P.paperInk)
        .onAppear { if scope == .panel { focus = .add } }
    }

    // MARK: Header

    private func header(_ sheet: DaySheet?) -> some View {
        var bits = ["\(day.day) \(MonthName.long[day.month - 1])" + (day.year != store.today.year ? " \(day.year)" : "")]
        if !isFuture, let s = Score.of(sheet) { bits.append("\(Score.format(s)) of 10") }
        if sheet?.edited == true { bits.append("edited") }
        if isFuture { bits.append("planned") }
        let title = scope == .panel && isToday ? "Today" : Weekday.long[day.weekday]

        return VStack(spacing: 2) {
            if onPickDay != nil {
                Button {
                    showPicker.toggle()
                } label: {
                    HStack(spacing: 6) {
                        Text(title)
                            .font(.system(size: 22, weight: .medium))
                        Image(systemName: "chevron.down")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(P.paperInk2)
                            .rotationEffect(.degrees(showPicker ? 180 : 0))
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 1)
                    .contentShape(Rectangle())
                }
                .buttonStyle(QuietButtonStyle())
                .foregroundStyle(P.paperInk)
                .help("Pick a day")
                .accessibilityLabel("\(title). Pick another day")
                .accessibilityAddTraits(.isHeader)
            } else {
                Text(title)
                    .font(.system(size: 22, weight: .medium))
                    .accessibilityAddTraits(.isHeader)
            }
            Text(bits.joined(separator: " · "))
                .font(.system(size: 12))
                .foregroundStyle(P.paperInk2)
                .monospacedDigit()
            if isToday && Score.of(sheet) == 10 {
                Text("Day complete.")
                    .font(.system(size: 12, weight: .semibold))
                    .padding(.top, 2)
                    .transition(.opacity.combined(with: .offset(y: 3)))
            } else if isToday && store.isLateNight {
                Text("Still \(Weekday.long[day.weekday]) until \(String(format: "%02d", store.data.dayEndHour)):00")
                    .font(.system(size: 12))
                    .foregroundStyle(P.paperInk2)
                    .padding(.top, 2)
            }
            if !isToday, let onPickDay {
                Button("Back to today") { onPickDay(nil) }
                    .buttonStyle(LinkTextStyle(strong: true))
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 28)
        .padding(.bottom, 10)
        .overlay(alignment: .topTrailing) {
            if scope == .panel {
                Button {
                    if isToday {
                        store.section = .today
                    } else {
                        store.section = .calendar
                        store.select(day)
                    }
                    openWindow(id: "main")
                    NSApp.activate()
                } label: {
                    Image(systemName: "arrow.up.left.and.arrow.down.right")
                        .font(.system(size: 11, weight: .medium))
                        .frame(width: 26, height: 26)
                        .contentShape(Rectangle())
                }
                .buttonStyle(QuietButtonStyle())
                .help("Open Blue Bit")
                .accessibilityLabel("Open Blue Bit")
                .offset(x: 8)
            }
        }
    }

    // MARK: Rows

    @ViewBuilder
    private func rows(_ tasks: [TaskItem]) -> some View {
        let list = VStack(spacing: 0) {
            ForEach(Array(tasks.enumerated()), id: \.element.id) { index, task in
                TaskRow(
                    task: task, day: day, canCheck: !isFuture,
                    isFocused: focus == .row(task.id),
                    onMove: { step in moveFocus(from: index, by: step, in: tasks) },
                    onRemove: {
                        let next = tasks.indices.contains(index + 1) ? tasks[index + 1].id : (index > 0 ? tasks[index - 1].id : nil)
                        store.remove(task.id, on: day)
                        focus = next.map { .row($0) } ?? .add
                    },
                    onJumpToAdd: { focus = .add }
                )
                .focused($focus, equals: .row(task.id))
            }
        }
        if scope == .panel && tasks.count > 9 {
            ScrollView { list }
                .scrollIndicators(.never) // Still scrolls; no bar on top of the checkboxes.
                .frame(height: 9 * 41)
        } else {
            list
        }
    }

    private func moveFocus(from index: Int, by step: Int, in tasks: [TaskItem]) {
        let target = index + step
        if tasks.indices.contains(target) {
            focus = .row(tasks[target].id)
        } else if target >= tasks.count {
            focus = .add
        }
    }

    private var addLine: some View {
        TextField("", text: $draft, prompt: Text(isPast ? "Add something you did…" : "Add a task…").foregroundStyle(P.paperInk2))
            .textFieldStyle(.plain)
            .font(.system(size: 16))
            .focused($focus, equals: .add)
            .onSubmit {
                if store.addTask(draft, on: day) { draft = "" }
                focus = .add
            }
            .onKeyPress(.upArrow) {
                guard let last = store.sheet(day)?.tasks.last else { return .ignored }
                focus = .row(last.id)
                return .handled
            }
            .frame(minHeight: 40)
            .padding(.horizontal, 2)
            .overlay(alignment: .bottom) { Rectangle().fill(P.paperRule).frame(height: 1) }
            .accessibilityLabel("Add a task. End with two or three exclamation marks for more stars.")
    }

    @ViewBuilder
    private func after(_ tasks: [TaskItem]) -> some View {
        if tasks.isEmpty {
            Text(isToday ? "A clean sheet. Write what today needs." : isFuture ? "Nothing planned yet." : "Nothing was tracked this day.")
                .font(.system(size: 12.5))
                .foregroundStyle(P.paperInk2)
                .multilineTextAlignment(.center)
                .padding(.top, 12)
        }
        if isFuture {
            let upcoming = store.data.upcomingRoutines(for: day)
            if !upcoming.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Routines will add")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(P.paperInk2)
                        .padding(.bottom, 2)
                    ForEach(upcoming) { r in
                        Text(r.title)
                            .font(.system(size: 15))
                            .foregroundStyle(P.paperInk2)
                            .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
                            .overlay(alignment: .bottom) { DashedRule() }
                    }
                }
                .padding(.top, 14)
            }
        }
    }
}

// MARK: - Task row

private struct TaskRow: View {
    @Environment(Store.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let task: TaskItem
    let day: DayKey
    let canCheck: Bool
    let isFocused: Bool
    let onMove: (Int) -> Void
    let onRemove: () -> Void
    let onJumpToAdd: () -> Void

    @State private var hovering = false
    @State private var editing = false
    @State private var text = ""
    @FocusState private var fieldFocused: Bool

    private var tip: String {
        let hint = "Click to edit"
        if task.isRoutine { return "Routine · \(hint)" }
        if let from = task.carriedFrom { return "Brought back from \(Weekday.long[from.weekday]) · \(hint)" }
        return hint
    }

    private func startEditing() {
        text = task.title
        editing = true
        fieldFocused = true
    }

    private func finishEditing(save: Bool) {
        guard editing else { return }
        editing = false
        if save { store.rename(task.id, on: day, to: text) }
    }

    var body: some View {
        let showControls = (hovering || isFocused) && !editing
        HStack(spacing: 8) {
            if editing {
                TextField("", text: $text)
                    .textFieldStyle(.plain)
                    .font(.system(size: 16))
                    .foregroundStyle(P.paperInk)
                    .focused($fieldFocused)
                    .onSubmit { finishEditing(save: true) }
                    .onExitCommand { finishEditing(save: false) }
                    .onChange(of: fieldFocused) { _, focused in
                        if !focused { finishEditing(save: true) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("Edit task")
            } else {
                Text(task.title)
                    .font(.system(size: 16))
                    .strikethrough(task.done, color: P.paperInk2)
                    .foregroundStyle(task.done ? P.paperInk2 : P.paperInk)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture { startEditing() }
                    .help(tip)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint("Edits the task")
            }

            StarsButton(stars: task.stars, earned: task.done, showEmpty: showControls) {
                store.setStars(task.id, on: day)
            }
            .opacity(task.stars > 1 || showControls ? 1 : 0)
            .allowsHitTesting(task.stars > 1 || showControls)

            Button(action: onRemove) {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
                    .frame(width: 20, height: 20)
                    .contentShape(Rectangle())
            }
            .buttonStyle(QuietButtonStyle())
            .opacity(showControls ? 1 : 0)
            .allowsHitTesting(showControls)
            .accessibilityLabel("Remove \(task.title)")

            CheckBox(on: task.done, enabled: canCheck) {
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { store.toggle(task.id, on: day) }
            }
            .accessibilityLabel(task.title)
        }
        .frame(minHeight: 40)
        .padding(.horizontal, 2)
        .background(isFocused ? P.paperHover : .clear)
        .overlay(alignment: .bottom) { Rectangle().fill(P.paperRule).frame(height: 1) }
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
        .focusable()
        .focusEffectDisabled()
        // Row shortcuts only apply while not typing in the edit field.
        .onKeyPress(.space) {
            guard !editing, canCheck else { return .ignored }
            store.toggle(task.id, on: day)
            return .handled
        }
        .onKeyPress(.return) {
            guard !editing else { return .ignored }
            startEditing()
            return .handled
        }
        .onKeyPress(characters: CharacterSet(charactersIn: "123")) { press in
            guard !editing, let n = Int(press.characters) else { return .ignored }
            store.setStars(task.id, on: day, to: n)
            return .handled
        }
        .onKeyPress(keys: [.delete, .deleteForward]) { _ in
            guard !editing else { return .ignored }
            onRemove()
            return .handled
        }
        .onKeyPress(.upArrow) { guard !editing else { return .ignored }; onMove(-1); return .handled }
        .onKeyPress(.downArrow) { guard !editing else { return .ignored }; onMove(1); return .handled }
        .onKeyPress(characters: CharacterSet(charactersIn: "nN")) { _ in
            guard !editing else { return .ignored }
            onJumpToAdd()
            return .handled
        }
        .accessibilityElement(children: .contain)
    }
}

// MARK: - Pieces

struct CheckBox: View {
    let on: Bool
    let enabled: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                RoundedRectangle(cornerRadius: 3)
                    .fill(on ? P.blue : Color.clear)
                RoundedRectangle(cornerRadius: 3)
                    .strokeBorder(on ? P.blue : P.paperInk2, style: StrokeStyle(lineWidth: 1.25, dash: enabled ? [] : [2, 2]))
                if on {
                    Image(systemName: "checkmark")
                        .font(.system(size: 9, weight: .heavy))
                        .foregroundStyle(P.onBlue)
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
            .frame(width: 15, height: 15)
            .padding(6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(-6)
        .disabled(!enabled)
        .help(enabled ? "" : "Check this off on the day")
        .accessibilityAddTraits(.isToggle)
        .accessibilityValue(on ? "Done" : "Not done")
    }
}

struct StarsButton: View {
    let stars: Int
    let earned: Bool
    let showEmpty: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 1) {
                ForEach(1...3, id: \.self) { i in
                    Image(systemName: "star.fill")
                        .font(.system(size: 9))
                        .foregroundStyle(i <= stars ? (earned ? P.blue : P.paperInk2) : P.paperInk2.opacity(0.35))
                        .opacity(i <= stars || showEmpty ? 1 : 0)
                }
            }
            .padding(.horizontal, 3)
            .frame(height: 22)
            .contentShape(Rectangle())
        }
        .buttonStyle(QuietButtonStyle())
        .help("Weight: click to change")
        .accessibilityLabel("Weight: \(stars) of 3 stars")
        .accessibilityHint("Changes the weight")
    }
}

private struct TrayView: View {
    @Environment(Store.self) private var store
    let tray: Tray
    let today: DayKey

    var body: some View {
        let when = tray.from == today.adding(days: -1) ? "yesterday" : Weekday.long[tray.from.weekday]
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                Text("\(tray.tasks.count) from \(when)")
                    .font(.system(size: 12.5))
                    .foregroundStyle(P.paperInk2)
                Spacer(minLength: 4)
                Button("Bring back") { store.bringBack() }
                    .buttonStyle(LinkTextStyle(strong: true))
                Button("Dismiss") { store.dismissTray() }
                    .buttonStyle(LinkTextStyle(strong: false))
                    .help("Leave them on \(Weekday.long[tray.from.weekday])'s sheet")
            }
            .padding(.bottom, 2)
            ForEach(tray.tasks) { t in
                HStack {
                    Text(t.title)
                        .font(.system(size: 15))
                        .foregroundStyle(P.paperInk2)
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Spacer()
                    Button { store.bringBack(t.id) } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 11, weight: .semibold))
                            .frame(width: 22, height: 22)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(QuietButtonStyle())
                    .help("Bring back")
                    .accessibilityLabel("Bring back \(t.title)")
                }
                .frame(minHeight: 34)
                .overlay(alignment: .bottom) { DashedRule() }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Unfinished tasks to bring back")
    }
}

struct DashedRule: View {
    var body: some View {
        Line()
            .stroke(P.paperRule, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
            .frame(height: 1)
    }

    nonisolated private struct Line: Shape {
        func path(in rect: CGRect) -> Path {
            Path { p in
                p.move(to: CGPoint(x: 0, y: rect.midY))
                p.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            }
        }
    }
}

/// Icon-sized buttons on the note: muted at rest, ink on hover, a soft fill when pressed.
struct QuietButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        QuietBody(configuration: configuration)
    }

    private struct QuietBody: View {
        let configuration: ButtonStyleConfiguration
        @State private var hovering = false
        var body: some View {
            configuration.label
                .foregroundStyle(hovering ? P.paperInk : P.paperInk2)
                .background(RoundedRectangle(cornerRadius: 5).fill(configuration.isPressed || hovering ? P.paperHover : .clear))
                .onHover { hovering = $0 }
        }
    }
}

struct LinkTextStyle: ButtonStyle {
    let strong: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 12.5, weight: strong ? .semibold : .medium))
            .foregroundStyle(strong ? P.paperInk : P.paperInk2)
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            .background(RoundedRectangle(cornerRadius: 5).fill(configuration.isPressed ? P.paperHover : .clear))
            .contentShape(Rectangle())
    }
}

// MARK: - Day picker (menu bar note)

/// A small month calendar for jumping the menu bar note to any day.
private struct MiniMonthPicker: View {
    @Environment(Store.self) private var store
    let selected: DayKey
    let onPick: (DayKey) -> Void
    @State private var month: MonthKey

    init(selected: DayKey, onPick: @escaping (DayKey) -> Void) {
        self.selected = selected
        self.onPick = onPick
        _month = State(initialValue: selected.monthKey)
    }

    var body: some View {
        let today = store.today
        let lead = month.firstDay.weekday
        let columns = Array(repeating: GridItem(.flexible(), spacing: 3), count: 7)
        VStack(spacing: 6) {
            HStack(spacing: 2) {
                Text("\(MonthName.long[month.month - 1]) \(String(month.year))")
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                pickerButton("chevron.left", label: "Previous month") { month = month.adding(months: -1) }
                Button("Today") { onPick(today) }
                    .buttonStyle(LinkTextStyle(strong: false))
                pickerButton("chevron.right", label: "Next month") { month = month.adding(months: 1) }
            }
            LazyVGrid(columns: columns, spacing: 3) {
                ForEach(0..<7, id: \.self) { i in
                    Text(Weekday.letter[i])
                        .font(.system(size: 10.5, weight: .medium))
                        .foregroundStyle(P.paperInk2)
                        .accessibilityHidden(true)
                }
                ForEach(0..<lead, id: \.self) { _ in Color.clear.frame(height: 28) }
                ForEach(month.days, id: \.self) { d in
                    dayButton(d, today: today)
                }
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 10).fill(P.paperHover))
    }

    private func dayButton(_ d: DayKey, today: DayKey) -> some View {
        let future = d > today
        let bin = future ? 0 : Score.bin(store.score(d))
        let planned = future && !(store.sheet(d)?.tasks.isEmpty ?? true)
        return Button { onPick(d) } label: {
            ZStack {
                RoundedRectangle(cornerRadius: 6)
                    .fill(bin == 0 ? Color.clear : P.heat[bin])
                Text("\(d.day)")
                    .font(.system(size: 12, weight: d == today ? .bold : .regular))
                    .monospacedDigit()
                    .foregroundStyle(bin == 0 ? P.paperInk : P.heatInk(bin))
                if planned {
                    Circle().fill(P.paperInk2).frame(width: 3, height: 3)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .padding(.bottom, 3)
                }
            }
            .frame(height: 28)
            .overlay {
                if d == selected {
                    RoundedRectangle(cornerRadius: 7).strokeBorder(P.paperInk.opacity(0.45), lineWidth: 1.5)
                } else if d == today {
                    RoundedRectangle(cornerRadius: 7).strokeBorder(P.blue, lineWidth: 1.5)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(Weekday.long[d.weekday]) \(d.day) \(MonthName.long[d.month - 1])\(d == today ? ", today" : "")")
    }

    private func pickerButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 11, weight: .semibold))
                .frame(width: 24, height: 24)
                .contentShape(Rectangle())
        }
        .buttonStyle(QuietButtonStyle())
        .accessibilityLabel(label)
    }
}
