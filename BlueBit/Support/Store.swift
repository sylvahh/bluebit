import AppKit
import BlueBitCore
import Foundation
import Observation

/// Holds Blue Bit's data, keeps "today" current, and saves to disk.
@MainActor @Observable
final class Store {
    enum Section: Hashable { case today, calendar, routines, settings }

    private(set) var data: BlueBitData
    /// The day being lived, which only changes at the configured day end.
    private(set) var today: DayKey
    /// Between midnight and the day end, when the clock already shows tomorrow.
    private(set) var isLateNight = false
    var selectedDay: DayKey
    var displayMonth: MonthKey
    var section: Section? = .calendar
    /// Set when the saved file couldn't be read and was set aside.
    var loadProblem: String?

    let fileURL: URL
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private var timer: Timer?
    @ObservationIgnored private var tokens: [NSObjectProtocol] = []

    init(fileURL: URL, seed: BlueBitData? = nil) {
        self.fileURL = fileURL
        var loaded: BlueBitData
        if let seed {
            loaded = seed
        } else {
            let (d, problem) = Store.loadOrRecover(fileURL)
            loaded = d
            loadProblem = problem
        }
        let now = Date()
        let t = logicalToday(now: now, dayEndHour: loaded.dayEndHour)
        loaded.rollover(to: t)
        data = loaded
        today = t
        selectedDay = t
        displayMonth = t.monthKey
        isLateNight = Calendar.current.component(.hour, from: now) < loaded.dayEndHour
        save()
        startClock()
    }

    static var defaultFileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Blue Bit", isDirectory: true).appendingPathComponent("data.json")
    }

    // MARK: Persistence

    private static func loadOrRecover(_ url: URL) -> (BlueBitData, String?) {
        guard FileManager.default.fileExists(atPath: url.path) else { return (BlueBitData(), nil) }
        do {
            return (try JSONDecoder().decode(BlueBitData.self, from: Data(contentsOf: url)), nil)
        } catch {
            let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
            let aside = url.deletingLastPathComponent().appendingPathComponent("data-unreadable-\(stamp).json")
            try? FileManager.default.moveItem(at: url, to: aside)
            return (BlueBitData(), "Blue Bit couldn't read its saved data, so it started a fresh file. The old file was kept as \(aside.lastPathComponent) in the same folder.")
        }
    }

    func save() {
        do {
            try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            try encoder.encode(data).write(to: fileURL, options: .atomic)
        } catch {
            NSLog("Blue Bit: saving failed: \(error.localizedDescription)")
        }
    }

    func flush() {
        saveTask?.cancel()
        saveTask = nil
        save()
    }

    private func scheduleSave() {
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            self?.save()
        }
    }

    private func change(_ edit: (inout BlueBitData) -> Void) {
        edit(&data)
        scheduleSave()
    }

    // MARK: Clock

    private func startClock() {
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refreshDay() }
        }
        let ws = NSWorkspace.shared.notificationCenter
        tokens.append(ws.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.refreshDay() }
        })
        tokens.append(NotificationCenter.default.addObserver(forName: .NSSystemClockDidChange, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.refreshDay() }
        })
        tokens.append(NotificationCenter.default.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.flush() }
        })
    }

    /// Re-reads the clock. Prepares a new sheet when the day has turned over.
    func refreshDay() {
        let now = Date()
        let late = Calendar.current.component(.hour, from: now) < data.dayEndHour
        if late != isLateNight { isLateNight = late }
        let t = logicalToday(now: now, dayEndHour: data.dayEndHour)
        guard t != today else { return }
        let followToday = selectedDay == today
        if t > today { data.rollover(to: t) }
        today = t
        if followToday {
            selectedDay = t
            displayMonth = t.monthKey
        }
        flush()
    }

    // MARK: Reading

    func score(_ day: DayKey) -> Double? { data.score(day) }
    func sheet(_ day: DayKey) -> DaySheet? { data.days[day] }

    // MARK: Tasks

    func toggle(_ id: UUID, on day: DayKey) { let t = today; change { $0.toggle(id, on: day, today: t) } }
    func setStars(_ id: UUID, on day: DayKey, to stars: Int? = nil) { let t = today; change { $0.setStars(id, on: day, to: stars, today: t) } }
    func remove(_ id: UUID, on day: DayKey) { let t = today; change { $0.removeTask(id, on: day, today: t) } }
    func rename(_ id: UUID, on day: DayKey, to text: String) { let t = today; change { $0.renameTask(id, on: day, to: text, today: t) } }

    @discardableResult
    func addTask(_ raw: String, on day: DayKey) -> Bool {
        guard parseTaskInput(raw) != nil else { return false }
        let t = today
        change { $0.addTask(raw, on: day, today: t) }
        return true
    }

    func bringBack(_ id: UUID? = nil) { let t = today; change { $0.bringBack(id, today: t) } }
    func dismissTray() { let t = today; change { $0.dismissTray(today: t) } }

    // MARK: Routines

    @discardableResult
    func addRoutine() -> UUID {
        var id = UUID()
        change { id = $0.addRoutine().id }
        return id
    }

    func updateRoutine(_ r: Routine) { change { $0.updateRoutine(r) } }
    func deleteRoutine(_ id: UUID) { change { $0.deleteRoutine(id) } }

    // MARK: Settings and navigation

    func setDayEnd(_ hour: Int) {
        change { $0.dayEndHour = min(6, max(0, hour)) }
        refreshDay()
    }

    func select(_ day: DayKey) {
        selectedDay = day
        if day.monthKey != displayMonth { displayMonth = day.monthKey }
    }

    func showMonth(offset: Int) { displayMonth = displayMonth.adding(months: offset) }

    func showToday() {
        displayMonth = today.monthKey
        selectedDay = today
    }
}
