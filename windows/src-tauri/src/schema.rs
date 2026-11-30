//! The shape of data.json, used to check every file read and every save before it is written.
//! It mirrors the Mac app's Swift Codable models (BlueBitCore/Models.swift) and is as strict:
//! required fields must be present with the right types, ids must be UUIDs and days real dates.
//! Unknown extra fields are allowed and kept, so a newer Mac app's file still opens.

// Most fields are read only to check the file's shape, never used afterwards.
#![allow(dead_code)]

use serde::{Deserialize, Deserializer};
use std::collections::BTreeMap;

/// A calendar day written "yyyy-MM-dd".
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct DayKey(pub String);

impl DayKey {
    pub fn parse(s: &str) -> Option<DayKey> {
        let b = s.as_bytes();
        if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
            return None;
        }
        let digits = |r: std::ops::Range<usize>| -> Option<u32> {
            let part = &s[r];
            if part.bytes().all(|c| c.is_ascii_digit()) { part.parse().ok() } else { None }
        };
        let (y, m, d) = (digits(0..4)?, digits(5..7)?, digits(8..10)?);
        if !(1..=12).contains(&m) || d < 1 || d > days_in_month(y, m) {
            return None;
        }
        Some(DayKey(s.to_string()))
    }
}

pub fn days_in_month(year: u32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
            if leap { 29 } else { 28 }
        }
    }
}

impl<'de> Deserialize<'de> for DayKey {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        DayKey::parse(&s).ok_or_else(|| serde::de::Error::custom(format!("bad day key {s}")))
    }
}

/// An id in the 8-4-4-4-12 hex form Swift's UUID reads and writes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Id(pub String);

impl<'de> Deserialize<'de> for Id {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        let ok = s.len() == 36
            && s.char_indices().all(|(i, c)| match i {
                8 | 13 | 18 | 23 => c == '-',
                _ => c.is_ascii_hexdigit(),
            });
        if ok { Ok(Id(s)) } else { Err(serde::de::Error::custom(format!("bad id {s}"))) }
    }
}

#[derive(Debug, Deserialize)]
pub struct TaskItem {
    pub id: Id,
    pub title: String,
    pub stars: i64,
    pub done: bool,
    #[serde(rename = "routineID", default)]
    pub routine_id: Option<Id>,
    #[serde(rename = "carriedFrom", default)]
    pub carried_from: Option<DayKey>,
}

#[derive(Debug, Deserialize)]
pub struct Tray {
    pub from: DayKey,
    pub tasks: Vec<TaskItem>,
}

#[derive(Debug, Deserialize)]
pub struct DaySheet {
    pub tasks: Vec<TaskItem>,
    #[serde(default)]
    pub tray: Option<Tray>,
    pub edited: bool,
}

#[derive(Debug, Deserialize)]
pub struct Routine {
    pub id: Id,
    pub title: String,
    pub stars: i64,
    pub weekdays: Vec<i64>,
}

#[derive(Debug, Deserialize)]
pub struct Data {
    pub version: i64,
    pub days: BTreeMap<String, DaySheet>,
    pub routines: Vec<Routine>,
    #[serde(rename = "dayEndHour")]
    pub day_end_hour: i64,
    #[serde(rename = "lastRolledDay", default)]
    pub last_rolled_day: Option<DayKey>,
}

impl Data {
    /// Parses and checks a file's text. The error says what's wrong, for the set-aside message.
    pub fn check(json: &str) -> Result<Data, String> {
        let data: Data = serde_json::from_str(json).map_err(|e| e.to_string())?;
        // Map keys arrive as plain strings; check each is a real day.
        if let Some(bad) = data.days.keys().find(|k| DayKey::parse(k).is_none()) {
            return Err(format!("bad day key {bad}"));
        }
        Ok(data)
    }

    /// Stars done ÷ stars planned × 10, to one decimal, for one day. None when nothing is planned.
    pub fn score(&self, day: &str) -> Option<f64> {
        let sheet = self.days.get(day)?;
        let planned: i64 = sheet.tasks.iter().map(|t| t.stars).sum();
        if planned <= 0 {
            return None;
        }
        let done: i64 = sheet.tasks.iter().filter(|t| t.done).map(|t| t.stars).sum();
        Some(((done as f64 / planned as f64) * 100.0).round() / 10.0)
    }
}

/// The day being lived: before the day-end hour, the clock's date still belongs to yesterday.
pub fn logical_today(year: i32, month: u32, day: u32, hour: u32, day_end_hour: i64) -> String {
    let (mut y, mut m, mut d) = (year, month, day);
    if (hour as i64) < day_end_hour {
        if d > 1 {
            d -= 1;
        } else {
            if m > 1 {
                m -= 1;
            } else {
                m = 12;
                y -= 1;
            }
            d = days_in_month(y as u32, m);
        }
    }
    format!("{y:04}-{m:02}-{d:02}")
}

/// The empty file a first launch starts with (the Mac app's `BlueBitData()`).
pub const EMPTY: &str = r#"{"version":1,"days":{},"routines":[],"dayEndHour":4}"#;

#[cfg(test)]
mod tests {
    use super::*;

    const MAC_DEMO: &str = include_str!("../../src/core/fixtures/mac-demo.json");

    #[test]
    fn reads_the_mac_apps_file() {
        let data = Data::check(MAC_DEMO).expect("the Mac app's demo file is valid");
        assert!(data.days.len() > 40);
        assert_eq!(data.day_end_hour, 4);
    }

    #[test]
    fn accepts_null_optionals_and_extra_fields() {
        let json = r#"{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"a20df68d-f65c-4201-ac53-dc8e46ec3fbd","title":"a","stars":1,"done":false,"routineID":null,"future":"ok"}],"edited":false,"tray":null}},"routines":[],"dayEndHour":4,"lastRolledDay":null,"somethingNew":true}"#;
        assert!(Data::check(json).is_ok());
    }

    #[test]
    fn refuses_damaged_files() {
        let bad = [
            "{",
            r#"{"version":1,"routines":[],"dayEndHour":4}"#,
            r#"{"version":1,"days":{"2026-02-30":{"tasks":[],"edited":false}},"routines":[],"dayEndHour":4}"#,
            r#"{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"x","title":"a","stars":1,"done":false}],"edited":false}},"routines":[],"dayEndHour":4}"#,
            r#"{"version":1,"days":{},"routines":[],"dayEndHour":"4"}"#,
            r#"{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"A20DF68D-F65C-4201-AC53-DC8E46EC3FBD","title":"a","stars":1}],"edited":false}},"routines":[],"dayEndHour":4}"#,
            r#"{"version":1,"days":{},"routines":[],"dayEndHour":4,"lastRolledDay":"yesterday"}"#,
        ];
        for json in bad {
            assert!(Data::check(json).is_err(), "should refuse {json}");
        }
    }

    #[test]
    fn day_keys() {
        assert!(DayKey::parse("2024-02-29").is_some());
        assert!(DayKey::parse("2026-02-29").is_none());
        assert!(DayKey::parse("2026-13-01").is_none());
        assert!(DayKey::parse("2026-1-01").is_none());
        assert!(DayKey::parse("+026-01-01").is_none());
    }

    #[test]
    fn scores_match_the_rules() {
        let json = r#"{"version":1,"days":{
            "2026-11-18":{"tasks":[
                {"id":"A20DF68D-F65C-4201-AC53-DC8E46EC3FB1","title":"a","stars":1,"done":true},
                {"id":"A20DF68D-F65C-4201-AC53-DC8E46EC3FB2","title":"b","stars":2,"done":false}],"edited":false},
            "2026-11-19":{"tasks":[],"edited":false}},"routines":[],"dayEndHour":4}"#;
        let data = Data::check(json).unwrap();
        assert_eq!(data.score("2026-11-18"), Some(3.3));
        assert_eq!(data.score("2026-11-19"), None);
        assert_eq!(data.score("2026-11-20"), None);
    }

    #[test]
    fn today_turns_over_at_the_day_end() {
        assert_eq!(logical_today(2026, 11, 19, 1, 4), "2026-11-18");
        assert_eq!(logical_today(2026, 11, 19, 4, 4), "2026-11-19");
        assert_eq!(logical_today(2026, 3, 1, 3, 4), "2026-02-28");
        assert_eq!(logical_today(2024, 3, 1, 3, 4), "2024-02-29");
        assert_eq!(logical_today(2027, 1, 1, 0, 4), "2026-12-31");
        assert_eq!(logical_today(2026, 11, 19, 0, 0), "2026-11-19");
    }

    #[test]
    fn the_empty_file_is_valid() {
        assert!(Data::check(EMPTY).is_ok());
    }
}
