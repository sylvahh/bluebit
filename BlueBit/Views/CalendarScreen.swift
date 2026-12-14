import BlueBitCore
import SwiftUI

struct CalendarScreen: View {
    @Environment(Store.self) private var store

    var body: some View {
        let month = store.displayMonth
        ScrollView {
            CalendarContent()
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 22)
        }
        .background(P.window)
        .navigationTitle("\(MonthName.long[month.month - 1]) \(String(month.year))")
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button { store.showMonth(offset: -1) } label: { Label("Previous month", systemImage: "chevron.left") }
                    .keyboardShortcut(.leftArrow, modifiers: .command)
                Button("Today") { store.showToday() }
                    .keyboardShortcut("t", modifiers: .command)
                Button { store.showMonth(offset: 1) } label: { Label("Next month", systemImage: "chevron.right") }
                    .keyboardShortcut(.rightArrow, modifiers: .command)
            }
        }
    }
}

/// The calendar page without its scroll view, so it can also be rendered to an image.
struct CalendarContent: View {
    @Environment(Store.self) private var store

    var body: some View {
        let month = store.displayMonth
        HStack(alignment: .top, spacing: 28) {
            VStack(alignment: .leading, spacing: 0) {
                GradeHeader(month: month)
                    .padding(.bottom, 18)
                MonthGrid(month: month)
                Legend()
                    .padding(.top, 12)
                Rectangle().fill(P.line).frame(height: 1)
                    .padding(.top, 20)
                WeekReport(day: store.selectedDay)
                    .padding(.top, 16)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // Drawn above the day's note, so hover labels near the Week column aren't hidden under it.
            .zIndex(1)

            NoteView(day: store.selectedDay, scope: .inspector)
                .id(store.selectedDay)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(P.line))
                // The day's note gets a fair share of the window (38%, 320–480 pt); the calendar takes the rest.
                .containerRelativeFrame(.horizontal) { length, _ in min(480, max(320, length * 0.38)) }
        }
    }
}

// MARK: - Grade

struct GradeHeader: View {
    @Environment(Store.self) private var store
    let month: MonthKey

    var body: some View {
        let name = MonthName.long[month.month - 1]
        HStack(spacing: 14) {
            if let r = store.data.monthResult(month, today: store.today) {
                let colors = P.grade(r.grade)
                GradeBadge(text: r.grade.rawValue, fill: colors.fill, ink: colors.ink)
                    .hoverTip(Grade.scaleDescription)
                    .accessibilityLabel("\(name) grade \(r.grade.rawValue)")
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(name) \(r.isFinal ? "grade" : "so far")")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(P.ink)
                    Text("\(Score.format(r.average)) average over \(r.scoredDays) day\(r.scoredDays == 1 ? "" : "s")\(r.isFinal ? "" : ". Final grade when the month ends.")")
                        .font(.system(size: 12.5))
                        .foregroundStyle(P.ink2)
                        .monospacedDigit()
                }
            } else {
                GradeBadge(text: "–", fill: P.heat[0], ink: P.ink2)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text("No grade yet")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(P.ink)
                    Text(emptyMessage(name))
                        .font(.system(size: 12.5))
                        .foregroundStyle(P.ink2)
                }
            }
        }
    }

    private func emptyMessage(_ name: String) -> String {
        let current = store.today.monthKey
        if month > current { return "This month hasn’t started." }
        if month == current { return "It starts after your first finished day. Empty days never count against you." }
        return "Nothing tracked in \(name)."
    }
}

struct GradeBadge: View {
    let text: String
    let fill: Color
    let ink: Color

    var body: some View {
        Text(text)
            .font(.system(size: 34, weight: .bold))
            .foregroundStyle(ink)
            .frame(width: 56, height: 56)
            .background(RoundedRectangle(cornerRadius: 14).fill(fill))
    }
}

// MARK: - Month grid

struct MonthGrid: View {
    @Environment(Store.self) private var store
    let month: MonthKey
    /// Width the window gives the grid. Read from a GeometryReader that fills the space it is offered,
    /// so the grid follows the window both when it grows and when it shrinks.
    @State private var width: CGFloat = 640
    @State private var hoveredRow: Int?

    private struct Metrics {
        let gap: CGFloat = 6
        let cell: CGSize
        let font: CGFloat
        let headFont: CGFloat
        let headHeight: CGFloat
        let rows: Int

        init(width: CGFloat, rows: Int) {
            let cellW = max(30, (width - 6 * 7) / 7.5)
            cell = CGSize(width: cellW, height: max(34, cellW * 0.8))
            font = min(20, max(13, cellW * 0.21))
            headFont = min(14, max(11.5, cellW * 0.15))
            headHeight = headFont + 8
            self.rows = rows
        }

        var height: CGFloat { headHeight + CGFloat(rows) * (cell.height + gap) }
    }

    var body: some View {
        let first = month.firstDay
        let lead = first.weekday
        let rows = Int((Double(lead + month.numberOfDays) / 7).rounded(.up))
        let start = first.adding(days: -lead)

        GeometryReader { g in
            let m = Metrics(width: g.size.width, rows: rows)
            VStack(spacing: m.gap) {
                HStack(spacing: m.gap) {
                    ForEach(0..<7, id: \.self) { i in
                        Text(Weekday.short[i]).frame(width: m.cell.width)
                    }
                    Text("Week").frame(width: m.cell.width / 2)
                }
                .font(.system(size: m.headFont, weight: .medium))
                .foregroundStyle(P.ink2)
                .frame(height: m.headHeight - m.gap, alignment: .top)
                .accessibilityHidden(true)

                ForEach(0..<rows, id: \.self) { r in
                    HStack(spacing: m.gap) {
                        ForEach(0..<7, id: \.self) { c in
                            let d = start.adding(days: r * 7 + c)
                            if d.monthKey == month {
                                DayCell(day: d, size: m.cell, fontSize: m.font)
                            } else {
                                Color.clear.frame(width: m.cell.width, height: m.cell.height)
                            }
                        }
                        WeekCell(monday: start.adding(days: r * 7), size: CGSize(width: m.cell.width / 2, height: m.cell.height), fontSize: m.font * 0.85)
                    }
                    .onHover { inside in
                        if inside { hoveredRow = r } else if hoveredRow == r { hoveredRow = nil }
                    }
                    .zIndex(hoveredRow == r ? 1 : 0)
                }
            }
            .frame(width: g.size.width, alignment: .leading)
            .onAppear { width = g.size.width }
            .onChange(of: g.size.width) { _, w in width = w }
        }
        .frame(height: Metrics(width: width, rows: rows).height)
    }
}

private struct DayCell: View {
    @Environment(Store.self) private var store
    let day: DayKey
    let size: CGSize
    let fontSize: CGFloat
    @State private var hovering = false

    var body: some View {
        let today = store.today
        let future = day > today
        let s = future ? nil : store.score(day)
        let bin = Score.bin(s)
        let planned = future && !(store.sheet(day)?.tasks.isEmpty ?? true)
        let selected = store.selectedDay == day
        let edited = store.sheet(day)?.edited == true
        let tip = "\(Weekday.short[day.weekday]) \(day.day) \(MonthName.short[day.month - 1]) · "
            + (s.map { "\(Score.format($0)) of 10" } ?? (future ? (planned ? "planned" : "nothing planned") : "no tasks"))
            + (edited ? " · edited" : "")

        Button { store.select(day) } label: {
            ZStack {
                RoundedRectangle(cornerRadius: 9)
                    .fill(future ? P.heat[0].opacity(0.55) : P.heat[bin])
                RoundedRectangle(cornerRadius: 9)
                    .strokeBorder(hovering ? P.ink2.opacity(0.55) : .clear, lineWidth: 1.5)
                Text("\(day.day)")
                    .font(.system(size: fontSize, weight: day == today ? .bold : .medium))
                    .foregroundStyle(day == today && bin < 4 ? P.ink : (future ? P.ink2 : P.heatInk(bin)))
                    .monospacedDigit()
                if planned {
                    Circle().fill(P.ink2).frame(width: 4, height: 4)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .padding(.bottom, 5)
                }
            }
            .frame(width: size.width, height: size.height)
            .overlay {
                if selected {
                    RoundedRectangle(cornerRadius: 11).strokeBorder(P.ink.opacity(0.38), lineWidth: 1.5).padding(-3.5)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .overlay(alignment: .top) { if hovering { TipLabel(text: tip).offset(y: -32) } }
        .zIndex(hovering ? 1 : 0)
        .animation(.easeOut(duration: 0.25), value: bin)
        .accessibilityLabel(tip)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct WeekCell: View {
    @Environment(Store.self) private var store
    let monday: DayKey
    let size: CGSize
    let fontSize: CGFloat
    @State private var hovering = false

    var body: some View {
        let stats = store.data.weekStats(monday: monday, today: store.today)
        let week = monday.isoWeek
        let tip = "Week \(week) · " + (stats.average.map { "average \(Score.format($0)) of 10" }
            ?? (monday > store.today ? "not started" : "no finished days yet"))
        Text("\(week)")
            .font(.system(size: fontSize, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(P.wkInk)
            .frame(width: size.width, height: size.height)
            .background(RoundedRectangle(cornerRadius: 9).fill(P.wk))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(hovering ? P.wkInk.opacity(0.5) : .clear, lineWidth: 1.5))
            .onHover { hovering = $0 }
            .overlay(alignment: .top) { if hovering { TipLabel(text: tip).offset(y: -32) } }
            .zIndex(hovering ? 1 : 0)
            .accessibilityElement()
            .accessibilityLabel(tip)
    }
}

private struct Legend: View {
    var body: some View {
        HStack(spacing: 4) {
            Spacer()
            Text("Less").padding(.trailing, 4)
            ForEach(1...5, id: \.self) { i in
                RoundedRectangle(cornerRadius: 3).fill(P.heat[i]).frame(width: 11, height: 11)
            }
            Text("More").padding(.leading, 4)
        }
        .font(.system(size: 11))
        .foregroundStyle(P.ink2)
        .accessibilityHidden(true)
    }
}

// MARK: - Week report

struct WeekReport: View {
    @Environment(Store.self) private var store
    let day: DayKey

    var body: some View {
        let today = store.today
        let monday = day.monday
        let end = monday.adding(days: 6)
        let stats = store.data.weekStats(monday: monday, today: today)
        let previous = store.data.weekStats(monday: monday.adding(days: -7), today: today).average
        let inWeek = today >= monday && today <= end
        let range = monday.month == end.month
            ? "\(monday.day)–\(end.day) \(MonthName.short[end.month - 1])"
            : "\(monday.day) \(MonthName.short[monday.month - 1]) – \(end.day) \(MonthName.short[end.month - 1])"

        VStack(alignment: .leading, spacing: 6) {
            Text("Week \(monday.isoWeek) · \(range)")
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(P.ink)
                .padding(.bottom, 4)

            HStack(spacing: 5) {
                ForEach(stats.days, id: \.self) { d in
                    let s = d <= today ? store.score(d) : nil
                    let bin = Score.bin(s)
                    VStack(spacing: 3) {
                        Text(Weekday.letter[d.weekday])
                            .font(.system(size: 11))
                            .foregroundStyle(P.ink2)
                        Text(s.map { Score.format($0) } ?? "")
                            .font(.system(size: 11.5, weight: .semibold))
                            .monospacedDigit()
                            .foregroundStyle(P.heatInk(bin == 0 ? 1 : bin))
                            .frame(width: 38, height: 30)
                            .background(RoundedRectangle(cornerRadius: 7).fill(P.heat[bin]))
                    }
                    .accessibilityElement()
                    .accessibilityLabel("\(Weekday.long[d.weekday]): \(s.map { Score.format($0) } ?? "no score")")
                }
            }
            .padding(.bottom, 6)

            Group {
                if stats.scoredDays == 0 {
                    Text(monday > today ? "This week hasn’t started yet." : inWeek ? "Today is still in progress. The week’s average starts once a day ends." : "Nothing tracked this week.")
                } else {
                    lead(stats, previous: previous)
                    if let best = stats.best, stats.scoredDays > 1 {
                        Text("Best day: ") + Text("\(Weekday.long[best.day.weekday]), \(Score.format(best.score))").foregroundStyle(P.ink).fontWeight(.semibold) + Text(".")
                    }
                    if stats.routinesTotal > 0 {
                        Text("Routines: ") + Text("\(stats.routinesDone) of \(stats.routinesTotal)").foregroundStyle(P.ink).fontWeight(.semibold) + Text(" done.")
                    }
                    Text("Stars earned: ") + Text("\(stats.starsDone) of \(stats.starsTotal)").foregroundStyle(P.ink).fontWeight(.semibold) + Text(".")
                    if let carried = stats.mostCarried {
                        Text("Carried over most: ") + Text(carried.title).foregroundStyle(P.ink).fontWeight(.semibold) + Text(carried.count > 1 ? " (\(carried.count) times)." : ".")
                    }
                    if inWeek { Text("Today is still in progress.") }
                }
            }
            .font(.system(size: 13))
            .foregroundStyle(P.ink2)
            .monospacedDigit()
            .frame(maxWidth: 420, alignment: .leading)
        }
    }

    private func lead(_ stats: WeekStats, previous: Double?) -> Text {
        var delta = ""
        if let previous, let avg = stats.average {
            let d = ((avg - previous) * 10).rounded() / 10
            delta = d == 0 ? ", the same as last week" : ", \(d > 0 ? "up" : "down") \(String(format: "%.1f", abs(d))) on last week"
        }
        let n = stats.scoredDays
        return Text(Score.format(stats.average)).font(.system(size: 15, weight: .semibold)).foregroundStyle(P.ink)
            + Text(" average over \(n) scored day\(n == 1 ? "" : "s")\(delta).").font(.system(size: 13.5)).foregroundStyle(P.ink)
    }
}

// MARK: - Tooltip

struct TipLabel: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 11.5, weight: .medium))
            .monospacedDigit()
            .foregroundStyle(P.tipInk)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(RoundedRectangle(cornerRadius: 6).fill(P.tipBg))
            .fixedSize()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

extension View {
    /// Shows a small label above the view on hover, without the system tooltip delay.
    func hoverTip(_ text: String) -> some View { modifier(HoverTip(text: text)) }
}

private struct HoverTip: ViewModifier {
    let text: String
    @State private var hovering = false
    func body(content: Content) -> some View {
        content
            .onHover { hovering = $0 }
            .overlay(alignment: .top) { if hovering { TipLabel(text: text).offset(y: -32) } }
            .zIndex(hovering ? 1 : 0)
    }
}
