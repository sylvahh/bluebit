import Foundation

public struct TaskItem: Identifiable, Codable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    /// Weight from 1 to 3.
    public var stars: Int
    public var done: Bool
    /// Set when the task was copied from a routine.
    public var routineID: UUID?
    /// Set when the task was brought back from an earlier day's carry-over tray.
    public var carriedFrom: DayKey?

    public init(id: UUID = UUID(), title: String, stars: Int = 1, done: Bool = false, routineID: UUID? = nil, carriedFrom: DayKey? = nil) {
        self.id = id
        self.title = title
        self.stars = min(3, max(1, stars))
        self.done = done
        self.routineID = routineID
        self.carriedFrom = carriedFrom
    }

    public var isRoutine: Bool { routineID != nil }
}

/// Unfinished tasks offered back on a new morning. Nothing moves until the person brings it.
public struct Tray: Codable, Hashable, Sendable {
    public var from: DayKey
    public var tasks: [TaskItem]

    public init(from: DayKey, tasks: [TaskItem]) {
        self.from = from
        self.tasks = tasks
    }
}

public struct DaySheet: Codable, Hashable, Sendable {
    public var tasks: [TaskItem]
    public var tray: Tray?
    /// Changed after the day ended.
    public var edited: Bool

    public init(tasks: [TaskItem] = [], tray: Tray? = nil, edited: Bool = false) {
        self.tasks = tasks
        self.tray = tray
        self.edited = edited
    }
}

public struct Routine: Identifiable, Codable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    public var stars: Int
    /// 0 = Monday … 6 = Sunday.
    public var weekdays: Set<Int>

    public init(id: UUID = UUID(), title: String, stars: Int = 1, weekdays: Set<Int> = Set(0...6)) {
        self.id = id
        self.title = title
        self.stars = min(3, max(1, stars))
        self.weekdays = weekdays
    }

    public var scheduleSummary: String {
        let sorted = weekdays.sorted()
        switch sorted {
        case Array(0...6): return "Every day"
        case Array(0...4): return "Weekdays"
        case [5, 6]: return "Weekends"
        case []: return "Paused, no days picked"
        default: return sorted.map { Weekday.short[$0] }.joined(separator: ", ")
        }
    }
}

public enum Weekday {
    public static let long = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    public static let short = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    public static let letter = ["M", "T", "W", "T", "F", "S", "S"]
}

public enum MonthName {
    public static let long = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    public static let short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
}

/// Everything Blue Bit stores, written to one JSON file.
public struct BlueBitData: Codable, Sendable {
    public static let currentVersion = 1

    public var version: Int
    public var days: [DayKey: DaySheet]
    public var routines: [Routine]
    /// Hour (0–6) at which the day turns over.
    public var dayEndHour: Int
    /// The last day a new sheet was prepared for. Rollover runs once per day.
    public var lastRolledDay: DayKey?

    public init(days: [DayKey: DaySheet] = [:], routines: [Routine] = [], dayEndHour: Int = 4, lastRolledDay: DayKey? = nil) {
        self.version = BlueBitData.currentVersion
        self.days = days
        self.routines = routines
        self.dayEndHour = dayEndHour
        self.lastRolledDay = lastRolledDay
    }
}
