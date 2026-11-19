import Foundation

// MARK: - Scores and grades

public enum Grade: String, Sendable, CaseIterable {
    case A, B, C, D, F

    /// A 8.5+, B 7+, C 5.5+, D 4+, F below.
    public init(average: Double) {
        switch average {
        case 8.5...: self = .A
        case 7...: self = .B
        case 5.5...: self = .C
        case 4...: self = .D
        default: self = .F
        }
    }

    public static let scaleDescription = "A 8.5+ · B 7+ · C 5.5+ · D 4+ · F below 4"
}

public enum Score {
    /// Stars done ÷ stars planned × 10, to one decimal. `nil` when nothing is planned.
    public static func of(_ sheet: DaySheet?) -> Double? {
        guard let sheet else { return nil }
        let planned = sheet.tasks.reduce(0) { $0 + $1.stars }
        guard planned > 0 else { return nil }
        let done = sheet.tasks.filter(\.done).reduce(0) { $0 + $1.stars }
        return (Double(done) / Double(planned) * 100).rounded() / 10
    }

    /// Mean of scores, to one decimal.
    public static func average(_ scores: [Double]) -> Double? {
        guard !scores.isEmpty else { return nil }
        return (scores.reduce(0, +) / Double(scores.count) * 10).rounded() / 10
    }

    /// "10" for a perfect score, otherwise one decimal; "–" for none.
    public static func format(_ s: Double?) -> String {
        guard let s else { return "–" }
        return s == 10 ? "10" : String(format: "%.1f", s)
    }

    /// Heatmap step: 0 = no tasks, 1–5 = rising score, 5 = a perfect 10.
    public static func bin(_ s: Double?) -> Int {
        guard let s else { return 0 }
        switch s {
        case 10...: return 5
        case 7.5...: return 4
        case 5...: return 3
        case 2.5...: return 2
        default: return 1
        }
    }
}

public struct WeekStats: Sendable {
    public var days: [DayKey]
    /// Average of finished days that had tasks. The day in progress is left out until it ends.
    public var average: Double?
    public var scoredDays: Int
    public var routinesDone: Int
    public var routinesTotal: Int
    public var starsDone: Int
    public var starsTotal: Int
    public var best: (day: DayKey, score: Double)?
    public var mostCarried: (title: String, count: Int)?
}

public struct MonthResult: Sendable {
    public var average: Double
    public var scoredDays: Int
    public var grade: Grade
    /// The month has ended, so the grade won't change.
    public var isFinal: Bool
}

public extension BlueBitData {
    func score(_ day: DayKey) -> Double? { Score.of(days[day]) }

    func weekStats(monday: DayKey, today: DayKey) -> WeekStats {
        let week = (0..<7).map { monday.adding(days: $0) }
        let finished = week.filter { $0 < today }
        let scored = finished.compactMap { d in score(d).map { (day: d, score: $0) } }
        var rDone = 0, rAll = 0, sDone = 0, sAll = 0
        var carried: [String: Int] = [:]
        var carriedOrder: [String] = []
        for d in finished {
            for t in days[d]?.tasks ?? [] {
                sAll += t.stars
                if t.done { sDone += t.stars }
                if t.isRoutine { rAll += 1; if t.done { rDone += 1 } }
                if t.carriedFrom != nil {
                    if carried[t.title] == nil { carriedOrder.append(t.title) }
                    carried[t.title, default: 0] += 1
                }
            }
        }
        let best = scored.reduce(nil as (day: DayKey, score: Double)?) { b, x in
            guard let b else { return x }
            return x.score > b.score ? x : b
        }
        let most = carriedOrder.reduce(nil as (title: String, count: Int)?) { m, title in
            let c = carried[title]!
            guard let m else { return (title, c) }
            return c > m.count ? (title, c) : m
        }
        return WeekStats(days: week, average: Score.average(scored.map(\.score)), scoredDays: scored.count,
                         routinesDone: rDone, routinesTotal: rAll, starsDone: sDone, starsTotal: sAll,
                         best: best, mostCarried: most)
    }

    /// The month's grade from its finished days. `nil` until a day with tasks has ended.
    func monthResult(_ month: MonthKey, today: DayKey) -> MonthResult? {
        let scores = month.days.filter { $0 < today }.compactMap { score($0) }
        guard let avg = Score.average(scores) else { return nil }
        return MonthResult(average: avg, scoredDays: scores.count, grade: Grade(average: avg), isFinal: month.lastDay < today)
    }
}

// MARK: - Editing

/// "Pay rent !!" → ("Pay rent", 2). Up to three trailing "!" set the stars; none means 1 star.
public func parseTaskInput(_ raw: String) -> (title: String, stars: Int)? {
    let v = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !v.isEmpty else { return nil }
    var bangs = 0
    var end = v.endIndex
    while end > v.startIndex, v[v.index(before: end)] == "!" {
        end = v.index(before: end)
        bangs += 1
    }
    let title = v[..<end].trimmingCharacters(in: .whitespaces)
    guard (1...3).contains(bangs), !title.isEmpty else { return (v, 1) }
    return (title, bangs)
}

public extension BlueBitData {
    private mutating func markEdited(_ day: DayKey, today: DayKey) {
        if day < today { days[day, default: DaySheet()].edited = true }
    }

    /// Checks or unchecks a task. Future days can't be checked off.
    @discardableResult
    mutating func toggle(_ id: UUID, on day: DayKey, today: DayKey) -> Bool {
        guard day <= today, let i = days[day]?.tasks.firstIndex(where: { $0.id == id }) else { return false }
        days[day]!.tasks[i].done.toggle()
        markEdited(day, today: today)
        return days[day]!.tasks[i].done
    }

    /// Sets stars, or cycles 1 → 2 → 3 → 1 when `stars` is nil.
    mutating func setStars(_ id: UUID, on day: DayKey, to stars: Int? = nil, today: DayKey) {
        guard let i = days[day]?.tasks.firstIndex(where: { $0.id == id }) else { return }
        let current = days[day]!.tasks[i].stars
        days[day]!.tasks[i].stars = min(3, max(1, stars ?? (current % 3 + 1)))
        markEdited(day, today: today)
    }

    mutating func removeTask(_ id: UUID, on day: DayKey, today: DayKey) {
        guard let i = days[day]?.tasks.firstIndex(where: { $0.id == id }) else { return }
        days[day]!.tasks.remove(at: i)
        markEdited(day, today: today)
    }

    /// Rewrites a task's title. Trailing "!!" / "!!!" also set the stars. Blank input changes nothing.
    /// Returns true when something changed.
    @discardableResult
    mutating func renameTask(_ id: UUID, on day: DayKey, to raw: String, today: DayKey) -> Bool {
        guard let parsed = parseTaskInput(raw), let i = days[day]?.tasks.firstIndex(where: { $0.id == id }) else { return false }
        let typed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let setsStars = parsed.title != typed
        var task = days[day]!.tasks[i]
        let before = task
        task.title = parsed.title
        if setsStars { task.stars = parsed.stars }
        guard task != before else { return false }
        days[day]!.tasks[i] = task
        markEdited(day, today: today)
        return true
    }

    @discardableResult
    mutating func addTask(_ raw: String, on day: DayKey, today: DayKey) -> TaskItem? {
        guard let parsed = parseTaskInput(raw) else { return nil }
        let task = TaskItem(title: parsed.title, stars: parsed.stars)
        days[day, default: DaySheet()].tasks.append(task)
        markEdited(day, today: today)
        return task
    }

    /// Brings one tray task (or all when `id` is nil) onto today's sheet.
    mutating func bringBack(_ id: UUID? = nil, today: DayKey) {
        guard var sheet = days[today], var tray = sheet.tray else { return }
        let taking = tray.tasks.filter { id == nil || $0.id == id }
        for t in taking {
            sheet.tasks.append(TaskItem(title: t.title, stars: t.stars, carriedFrom: tray.from))
        }
        tray.tasks.removeAll { t in taking.contains { $0.id == t.id } }
        sheet.tray = tray.tasks.isEmpty ? nil : tray
        days[today] = sheet
    }

    /// Dismisses the tray. The tasks stay on the day they came from.
    mutating func dismissTray(today: DayKey) {
        days[today]?.tray = nil
    }

    // MARK: Routines

    mutating func addRoutine(title: String = "New routine") -> Routine {
        let r = Routine(title: title)
        routines.append(r)
        return r
    }

    mutating func updateRoutine(_ r: Routine) {
        guard let i = routines.firstIndex(where: { $0.id == r.id }) else { return }
        routines[i] = r
    }

    mutating func deleteRoutine(_ id: UUID) {
        routines.removeAll { $0.id == id }
    }

    /// Routines that will be added to a future day when it arrives.
    func upcomingRoutines(for day: DayKey) -> [Routine] {
        let existing = Set((days[day]?.tasks ?? []).compactMap(\.routineID))
        return routines.filter { $0.weekdays.contains(day.weekday) && !existing.contains($0.id) }
    }
}

// MARK: - Rollover

public extension BlueBitData {
    /// Prepares the sheet for a new day. Runs at most once per day: adds that weekday's
    /// routines and offers unfinished tasks from the last earlier sheet in a tray.
    /// Days the app wasn't running stay empty. Returns true when a new sheet was prepared.
    @discardableResult
    mutating func rollover(to today: DayKey) -> Bool {
        if let last = lastRolledDay, today <= last { return false }

        let existing = days[today]?.tasks ?? []
        let present = Set(existing.compactMap(\.routineID))
        let fromRoutines = routines
            .filter { $0.weekdays.contains(today.weekday) && !present.contains($0.id) }
            .map { TaskItem(title: $0.title, stars: $0.stars, routineID: $0.id) }

        var sheet = days[today] ?? DaySheet()
        sheet.tasks = fromRoutines + existing

        let source = days.keys.filter { $0 < today && !(days[$0]?.tasks.isEmpty ?? true) }.max()
        if let source {
            let unfinished = days[source]!.tasks.filter { !$0.done && !$0.isRoutine }
            if !unfinished.isEmpty {
                sheet.tray = Tray(from: source, tasks: unfinished.map { TaskItem(title: $0.title, stars: $0.stars) })
            }
        }

        days[today] = sheet
        lastRolledDay = today
        return true
    }
}
