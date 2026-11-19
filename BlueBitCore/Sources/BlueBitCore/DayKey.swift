import Foundation

/// A calendar day with no time or time zone attached. All day arithmetic runs on a fixed
/// Gregorian calendar in UTC so it never shifts with daylight saving or the user's locale.
public struct DayKey: Hashable, Comparable, Sendable, CustomStringConvertible {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// Parses "yyyy-MM-dd".
    public init?(_ string: String) {
        let parts = string.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
        self.init(year: parts[0], month: parts[1], day: parts[2])
    }

    /// The day `date` falls on in `calendar` (normally the user's current calendar and time zone).
    public init(date: Date, calendar: Calendar = .current) {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(year: c.year!, month: c.month!, day: c.day!)
    }

    public var description: String { String(format: "%04d-%02d-%02d", year, month, day) }

    public static func < (a: DayKey, b: DayKey) -> Bool {
        (a.year, a.month, a.day) < (b.year, b.month, b.day)
    }

    static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        c.firstWeekday = 2
        return c
    }()

    static let iso: Calendar = {
        var c = Calendar(identifier: .iso8601)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }()

    /// Noon UTC on this day. Only for arithmetic, never for display in a local time zone.
    var anchor: Date {
        DayKey.utc.date(from: DateComponents(year: year, month: month, day: day, hour: 12))!
    }

    public func adding(days n: Int) -> DayKey {
        let d = DayKey.utc.date(byAdding: .day, value: n, to: anchor)!
        return DayKey(date: d, calendar: DayKey.utc)
    }

    /// Whole days from `self` to `other` (positive when `other` is later).
    public func days(to other: DayKey) -> Int {
        DayKey.utc.dateComponents([.day], from: anchor, to: other.anchor).day!
    }

    /// 0 = Monday … 6 = Sunday.
    public var weekday: Int {
        (DayKey.utc.component(.weekday, from: anchor) + 5) % 7
    }

    public var monday: DayKey { adding(days: -weekday) }

    /// ISO 8601 week number (weeks run Monday to Sunday; week 1 holds the year's first Thursday).
    public var isoWeek: Int { DayKey.iso.component(.weekOfYear, from: anchor) }

    public var monthKey: MonthKey { MonthKey(year: year, month: month) }

    /// The week starting at this day's Monday.
    public var weekDays: [DayKey] { (0..<7).map { monday.adding(days: $0) } }
}

extension DayKey: Codable {
    public init(from decoder: Decoder) throws {
        let s = try decoder.singleValueContainer().decode(String.self)
        guard let k = DayKey(s) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad day key \(s)"))
        }
        self = k
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(description)
    }
}

extension DayKey: CodingKeyRepresentable {
    public var codingKey: CodingKey { AnyKey(stringValue: description) }
    public init?<T: CodingKey>(codingKey: T) { self.init(codingKey.stringValue) }
}

struct AnyKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}

public struct MonthKey: Hashable, Comparable, Sendable, CustomStringConvertible {
    public let year: Int
    public let month: Int

    public init(year: Int, month: Int) {
        self.year = year
        self.month = month
    }

    public static func < (a: MonthKey, b: MonthKey) -> Bool { (a.year, a.month) < (b.year, b.month) }

    public var description: String { String(format: "%04d-%02d", year, month) }

    public var firstDay: DayKey { DayKey(year: year, month: month, day: 1) }

    public var numberOfDays: Int {
        DayKey.utc.range(of: .day, in: .month, for: firstDay.anchor)!.count
    }

    public var days: [DayKey] { (1...numberOfDays).map { DayKey(year: year, month: month, day: $0) } }

    public var lastDay: DayKey { DayKey(year: year, month: month, day: numberOfDays) }

    public func adding(months n: Int) -> MonthKey {
        let total = year * 12 + (month - 1) + n
        return MonthKey(year: total / 12, month: total % 12 + 1)
    }
}

/// The day a person is "living", given when their day ends. With a 4am day end, 1:30am on
/// Thursday still belongs to Wednesday's sheet.
public func logicalToday(now: Date, dayEndHour: Int, calendar: Calendar = .current) -> DayKey {
    let hour = calendar.component(.hour, from: now)
    let today = DayKey(date: now, calendar: calendar)
    return hour < dayEndHour ? today.adding(days: -1) : today
}
