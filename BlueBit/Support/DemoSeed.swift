import BlueBitCore
import Foundation

/// Example data for screenshots, used only with the `-seedDemo` launch argument.
enum DemoSeed {
    static func make(now: Date = Date()) -> BlueBitData {
        var rng = SeededGenerator(seed: 18_112_026)
        let today = logicalToday(now: now, dayEndHour: 4)
        let workout = Routine(title: "Workout", stars: 2, weekdays: [0, 2, 4])
        let deep = Routine(title: "Deep work, 2 hours", stars: 3, weekdays: Set(0...4))
        let read = Routine(title: "Read 20 pages", stars: 1)
        let organise = Routine(title: "Organise next day", stars: 1)
        let review = Routine(title: "Weekly review", stars: 2, weekdays: [6])
        let routines = [workout, deep, read, organise, review]
        let pool: [(String, Int)] = [("Reply to client emails", 2), ("Groceries", 1), ("Clean the desk", 1), ("Draft newsletter", 2),
                                     ("Book dentist", 1), ("Stretch 15 min", 1), ("Update resume", 2), ("Water plants", 1),
                                     ("Plan the weekend", 1), ("Pay electricity bill", 2), ("Back up laptop", 1), ("Call the bank", 1)]

        var data = BlueBitData(routines: routines, dayEndHour: 4, lastRolledDay: today)
        var d = today.adding(days: -50)
        while d < today.adding(days: -2) {
            defer { d = d.adding(days: 1) }
            if Double.random(in: 0..<1, using: &rng) < 0.08 { continue }
            var tasks = routines.filter { $0.weekdays.contains(d.weekday) }
                .map { TaskItem(title: $0.title, stars: $0.stars, routineID: $0.id) }
            var used = Set<String>()
            for _ in 0..<Int.random(in: 1...3, using: &rng) {
                let p = pool[Int.random(in: 0..<pool.count, using: &rng)]
                guard used.insert(p.0).inserted else { continue }
                var t = TaskItem(title: p.0, stars: p.1)
                if Double.random(in: 0..<1, using: &rng) < 0.16 { t.carriedFrom = d.adding(days: -1) }
                tasks.append(t)
            }
            let p = min(1, 0.42 + Double.random(in: 0..<0.68, using: &rng))
            for i in tasks.indices {
                tasks[i].done = Double.random(in: 0..<1, using: &rng) < (tasks[i].stars == 3 ? p + 0.12 : p)
            }
            data.days[d] = DaySheet(tasks: tasks)
        }

        func task(_ t: String, _ s: Int, done: Bool = false) -> TaskItem { TaskItem(title: t, stars: s, done: done) }
        func r(_ x: Routine, done: Bool = false) -> TaskItem { TaskItem(title: x.title, stars: x.stars, done: done, routineID: x.id) }
        let yesterday = today.adding(days: -1)
        data.days[today.adding(days: -2)] = DaySheet(tasks: [r(deep, done: true), r(read, done: true), r(organise), task("Invoice for October", 2), task("Book dentist", 1, done: true)])
        data.days[yesterday] = DaySheet(tasks: [r(deep, done: true), r(read, done: true), r(organise, done: true),
                                                TaskItem(title: "Invoice for October", stars: 2, carriedFrom: today.adding(days: -2)),
                                                task("Fix bike light", 1), task("Reply to client emails", 2, done: true)])
        var todays = [task("Apply for jobs", 3), r(deep, done: true), task("Build onboarding flow", 2)]
        if workout.weekdays.contains(today.weekday) { todays.append(r(workout, done: true)) }
        todays += [r(read), task("Groceries", 1, done: true), r(organise)]
        data.days[today] = DaySheet(tasks: todays, tray: Tray(from: yesterday, tasks: [task("Invoice for October", 2), task("Fix bike light", 1)]))
        if let edited = data.days.keys.filter({ $0 < today.adding(days: -5) }).max() { data.days[edited]?.edited = true }
        data.days[today.adding(days: 2)] = DaySheet(tasks: [task("Dentist at 10:30", 2)])
        data.days[today.adding(days: 6)] = DaySheet(tasks: [task("Send birthday gift", 2)])
        return data
    }
}

/// Deterministic random numbers so demo screenshots are repeatable.
struct SeededGenerator: RandomNumberGenerator {
    private var state: UInt64
    init(seed: UInt64) { state = seed }
    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}
