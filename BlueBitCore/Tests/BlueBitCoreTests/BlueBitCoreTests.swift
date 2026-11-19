import Foundation
import Testing
@testable import BlueBitCore

private func k(_ s: String) -> DayKey { DayKey(s)! }

private func sheet(_ tasks: [(Int, Bool)]) -> DaySheet {
    DaySheet(tasks: tasks.map { TaskItem(title: "t", stars: $0.0, done: $0.1) })
}

@Suite("Dates")
struct DateTests {
    @Test func parsesAndFormats() {
        #expect(k("2026-11-18").description == "2026-11-18")
        #expect(DayKey("2026-13-01") == nil)
        #expect(DayKey("nonsense") == nil)
    }

    @Test func arithmeticCrossesMonthsAndYears() {
        #expect(k("2026-11-30").adding(days: 1) == k("2026-12-01"))
        #expect(k("2026-12-31").adding(days: 1) == k("2027-01-01"))
        #expect(k("2026-03-01").adding(days: -1) == k("2026-02-28"))
        #expect(k("2026-11-16").days(to: k("2026-11-19")) == 3)
    }

    @Test func weekdaysStartOnMonday() {
        #expect(k("2026-11-16").weekday == 0) // Monday
        #expect(k("2026-11-18").weekday == 2) // Wednesday
        #expect(k("2026-11-22").weekday == 6) // Sunday
        #expect(k("2026-11-22").monday == k("2026-11-16"))
    }

    @Test(arguments: [
        ("2026-11-18", 47), ("2026-01-01", 1), ("2026-12-31", 53),
        ("2027-01-03", 53), ("2027-01-04", 1), ("2024-12-30", 1),
    ])
    func isoWeekNumbers(day: String, week: Int) {
        #expect(k(day).isoWeek == week)
    }

    @Test func months() {
        let m = MonthKey(year: 2026, month: 2)
        #expect(m.numberOfDays == 28)
        #expect(MonthKey(year: 2026, month: 12).adding(months: 1) == MonthKey(year: 2027, month: 1))
        #expect(MonthKey(year: 2026, month: 1).adding(months: -1) == MonthKey(year: 2025, month: 12))
    }

    @Test func dayEndsAtConfiguredHour() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Paris")!
        func at(_ h: Int, _ m: Int) -> Date {
            cal.date(from: DateComponents(year: 2026, month: 11, day: 19, hour: h, minute: m))!
        }
        #expect(logicalToday(now: at(1, 30), dayEndHour: 4, calendar: cal) == k("2026-11-18"))
        #expect(logicalToday(now: at(3, 59), dayEndHour: 4, calendar: cal) == k("2026-11-18"))
        #expect(logicalToday(now: at(4, 0), dayEndHour: 4, calendar: cal) == k("2026-11-19"))
        #expect(logicalToday(now: at(0, 10), dayEndHour: 0, calendar: cal) == k("2026-11-19"))
    }

    @Test func dictionaryOfDaysEncodesAsObject() throws {
        let data = BlueBitData(days: [k("2026-11-18"): sheet([(2, true)])])
        let json = String(decoding: try JSONEncoder().encode(data), as: UTF8.self)
        #expect(json.contains("\"2026-11-18\""))
        let back = try JSONDecoder().decode(BlueBitData.self, from: Data(json.utf8))
        #expect(back.days[k("2026-11-18")]?.tasks.first?.stars == 2)
    }
}

@Suite("Scoring")
struct ScoringTests {
    @Test func dayScoreIsStarWeighted() {
        // 2+3+1+... the prototype's today: planned 11, done 6 → 5.5
        #expect(Score.of(sheet([(2, true), (1, false), (1, false), (3, true), (3, false), (1, true)])) == 5.5)
        #expect(Score.of(sheet([(1, true), (1, true)])) == 10)
        #expect(Score.of(sheet([(1, false)])) == 0)
        #expect(Score.of(DaySheet()) == nil)
        #expect(Score.of(nil) == nil)
    }

    @Test func roundsToOneDecimalLikeThePrototype() {
        // 1 of 3 stars = 3.333 → 3.3; 2 of 3 = 6.666 → 6.7
        #expect(Score.of(sheet([(1, true), (2, false)])) == 3.3)
        #expect(Score.of(sheet([(2, true), (1, false)])) == 6.7)
    }

    @Test func formatting() {
        #expect(Score.format(10) == "10")
        #expect(Score.format(7) == "7.0")
        #expect(Score.format(nil) == "–")
    }

    @Test func bins() {
        #expect(Score.bin(nil) == 0)
        #expect(Score.bin(0) == 1)
        #expect(Score.bin(2.5) == 2)
        #expect(Score.bin(5) == 3)
        #expect(Score.bin(7.5) == 4)
        #expect(Score.bin(9.9) == 4)
        #expect(Score.bin(10) == 5)
    }

    @Test func grades() {
        #expect(Grade(average: 8.5) == .A)
        #expect(Grade(average: 8.4) == .B)
        #expect(Grade(average: 7) == .B)
        #expect(Grade(average: 5.5) == .C)
        #expect(Grade(average: 4) == .D)
        #expect(Grade(average: 3.9) == .F)
    }

    @Test func weekLeavesOutTodayAndEmptyDays() {
        let today = k("2026-11-18")
        let data = BlueBitData(days: [
            k("2026-11-16"): sheet([(1, true)]),           // 10
            k("2026-11-17"): sheet([(1, true), (1, false)]), // 5
            today: sheet([(1, false)]),                    // 0, in progress, ignored
        ])
        let w = data.weekStats(monday: k("2026-11-16"), today: today)
        #expect(w.average == 7.5)
        #expect(w.scoredDays == 2)
        #expect(w.best?.day == k("2026-11-16"))
        #expect(w.starsDone == 2 && w.starsTotal == 3)
    }

    @Test func monthGradeNeedsAFinishedDay() {
        let data = BlueBitData(days: [k("2026-12-01"): sheet([(1, false)])])
        // On the 1st, the only day is still in progress, so there's no grade.
        #expect(data.monthResult(MonthKey(year: 2026, month: 12), today: k("2026-12-01")) == nil)
        // Once it ends it counts: 0 → F.
        let r = data.monthResult(MonthKey(year: 2026, month: 12), today: k("2026-12-02"))
        #expect(r?.grade == .F)
        #expect(r?.isFinal == false)
        #expect(data.monthResult(MonthKey(year: 2026, month: 12), today: k("2027-01-01"))?.isFinal == true)
    }
}

@Suite("Editing")
struct EditingTests {
    @Test func parsesStarsFromExclamationMarks() {
        #expect(parseTaskInput("Pay rent !!")! == ("Pay rent", 2))
        #expect(parseTaskInput("Ship it!!!")! == ("Ship it", 3))
        #expect(parseTaskInput("Groceries")! == ("Groceries", 1))
        #expect(parseTaskInput("Wow !!!!")! == ("Wow !!!!", 1))
        #expect(parseTaskInput("!!")! == ("!!", 1))
        #expect(parseTaskInput("   ") == nil)
    }

    @Test func futureDaysCantBeCheckedAndPastDaysGetMarkedEdited() {
        let today = k("2026-11-18")
        var data = BlueBitData()
        let future = data.addTask("Dentist", on: k("2026-11-20"), today: today)!
        let result1 = data.toggle(future.id, on: k("2026-11-20"), today: today)
        #expect(result1 == false)
        #expect(data.days[k("2026-11-20")]?.edited == false)

        let past = data.addTask("Forgot this", on: k("2026-11-17"), today: today)!
        #expect(data.days[k("2026-11-17")]?.edited == true)
        data.days[k("2026-11-17")]!.edited = false
        let result2 = data.toggle(past.id, on: k("2026-11-17"), today: today)
        #expect(result2 == true)
        #expect(data.days[k("2026-11-17")]?.edited == true)

        let now = data.addTask("Today thing", on: today, today: today)!
        data.toggle(now.id, on: today, today: today)
        #expect(data.days[today]?.edited == false)
    }

    @Test func renamingRewritesTheTitle() {
        let today = k("2026-11-18")
        var data = BlueBitData()
        let t = data.addTask("Aply for jobs !!!", on: today, today: today)!
        let fixed = data.renameTask(t.id, on: today, to: "  Apply for jobs ", today: today)
        #expect(fixed)
        #expect(data.days[today]?.tasks[0].title == "Apply for jobs")
        #expect(data.days[today]?.tasks[0].stars == 3) // no "!" typed, so stars stay
        let restarred = data.renameTask(t.id, on: today, to: "Apply for jobs !", today: today)
        #expect(restarred)
        #expect(data.days[today]?.tasks[0].stars == 1)
        let blank = data.renameTask(t.id, on: today, to: "   ", today: today)
        #expect(blank == false)
        #expect(data.days[today]?.tasks[0].title == "Apply for jobs")
        #expect(data.days[today]?.edited == false)
    }

    @Test func renamingAPastTaskMarksTheDayEditedOnlyWhenItChanges() {
        let today = k("2026-11-18"), past = k("2026-11-17")
        var data = BlueBitData(days: [past: DaySheet(tasks: [TaskItem(title: "Gym")])])
        let id = data.days[past]!.tasks[0].id
        let same = data.renameTask(id, on: past, to: "Gym", today: today)
        #expect(same == false)
        #expect(data.days[past]?.edited == false)
        let changed = data.renameTask(id, on: past, to: "Gym, legs", today: today)
        #expect(changed)
        #expect(data.days[past]?.edited == true)
    }

    @Test func starsCycle() {
        let today = k("2026-11-18")
        var data = BlueBitData()
        let t = data.addTask("A", on: today, today: today)!
        data.setStars(t.id, on: today, today: today)
        #expect(data.days[today]?.tasks[0].stars == 2)
        data.setStars(t.id, on: today, to: 3, today: today)
        data.setStars(t.id, on: today, today: today)
        #expect(data.days[today]?.tasks[0].stars == 1)
    }
}

@Suite("Rollover")
struct RolloverTests {
    let weekdays = Routine(title: "Deep work", stars: 3, weekdays: Set(0...4))
    let everyDay = Routine(title: "Read", stars: 1)

    @Test func newDayGetsRoutinesAndATray() {
        var data = BlueBitData(routines: [weekdays, everyDay], lastRolledDay: k("2026-11-17"))
        data.days[k("2026-11-17")] = DaySheet(tasks: [
            TaskItem(title: "Invoice", stars: 2),
            TaskItem(title: "Done thing", done: true),
            TaskItem(title: "Read", routineID: everyDay.id), // unfinished routine: not carried
        ])
        let result3 = data.rollover(to: k("2026-11-18"))
        #expect(result3)
        let s = data.days[k("2026-11-18")]!
        #expect(s.tasks.map(\.title) == ["Deep work", "Read"])
        #expect(s.tray?.from == k("2026-11-17"))
        #expect(s.tray?.tasks.map(\.title) == ["Invoice"])
        #expect(data.lastRolledDay == k("2026-11-18"))
    }

    @Test func runningTwiceOnTheSameDayChangesNothing() {
        var data = BlueBitData(routines: [everyDay], lastRolledDay: k("2026-11-17"))
        data.days[k("2026-11-17")] = DaySheet(tasks: [TaskItem(title: "Left over")])
        data.rollover(to: k("2026-11-18"))
        data.dismissTray(today: k("2026-11-18"))
        let result4 = data.rollover(to: k("2026-11-18"))
        #expect(result4 == false)
        #expect(data.days[k("2026-11-18")]!.tasks.count == 1)
        #expect(data.days[k("2026-11-18")]!.tray == nil) // a dismissed tray stays gone
    }

    @Test func dismissedTraySurvivesAReload() throws {
        var data = BlueBitData(routines: [everyDay], lastRolledDay: k("2026-11-17"))
        data.days[k("2026-11-17")] = DaySheet(tasks: [TaskItem(title: "Left over")])
        data.rollover(to: k("2026-11-18"))
        data.dismissTray(today: k("2026-11-18"))
        var reloaded = try JSONDecoder().decode(BlueBitData.self, from: JSONEncoder().encode(data))
        reloaded.rollover(to: k("2026-11-18"))
        #expect(reloaded.days[k("2026-11-18")]!.tray == nil)
    }

    @Test func afterAGapTheTrayComesFromTheLastActiveSheet() {
        var data = BlueBitData(routines: [everyDay], lastRolledDay: k("2026-11-15"))
        data.days[k("2026-11-15")] = DaySheet(tasks: [TaskItem(title: "Old task")])
        data.rollover(to: k("2026-11-18"))
        #expect(data.days[k("2026-11-16")] == nil) // skipped days stay empty
        #expect(data.days[k("2026-11-17")] == nil)
        #expect(data.days[k("2026-11-18")]!.tray?.from == k("2026-11-15"))
    }

    @Test func plannedDayKeepsItsTasksAfterTheRoutines() {
        var data = BlueBitData(routines: [weekdays], lastRolledDay: k("2026-11-19"))
        data.days[k("2026-11-20")] = DaySheet(tasks: [TaskItem(title: "Dentist", stars: 2)])
        data.rollover(to: k("2026-11-20"))
        #expect(data.days[k("2026-11-20")]!.tasks.map(\.title) == ["Deep work", "Dentist"])
    }

    @Test func routinesOnlyOnTheirWeekdays() {
        var data = BlueBitData(routines: [weekdays], lastRolledDay: k("2026-11-20"))
        data.rollover(to: k("2026-11-21")) // Saturday
        #expect(data.days[k("2026-11-21")]!.tasks.isEmpty)
    }

    @Test func bringingBackMarksWhereItCameFrom() {
        var data = BlueBitData(lastRolledDay: k("2026-11-17"))
        data.days[k("2026-11-17")] = DaySheet(tasks: [TaskItem(title: "A"), TaskItem(title: "B", stars: 2)])
        data.rollover(to: k("2026-11-18"))
        let first = data.days[k("2026-11-18")]!.tray!.tasks[0].id
        data.bringBack(first, today: k("2026-11-18"))
        #expect(data.days[k("2026-11-18")]!.tasks.map(\.title) == ["A"])
        #expect(data.days[k("2026-11-18")]!.tasks[0].carriedFrom == k("2026-11-17"))
        #expect(data.days[k("2026-11-18")]!.tray?.tasks.count == 1)
        data.bringBack(today: k("2026-11-18"))
        #expect(data.days[k("2026-11-18")]!.tray == nil)
        #expect(data.days[k("2026-11-18")]!.tasks.last?.stars == 2)
    }

    @Test func firstEverLaunchJustPreparesToday() {
        var data = BlueBitData()
        let result5 = data.rollover(to: k("2026-11-18"))
        #expect(result5)
        #expect(data.days[k("2026-11-18")] == DaySheet())
    }
}
