//! The master copy of the data, its revision number, and the file on disk.
//!
//! Each window keeps its own copy and sends every change here with the revision it was based
//! on. A change based on an older revision is refused and answered with the newer data, so the
//! window can replay its edit on top (see src/store/sync.ts). Every accepted change is checked
//! against the schema and written to disk at once, atomically: a crash or power cut leaves
//! either the old file or the new one, never half of each.

use crate::schema::{Data, EMPTY};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub struct Store {
    pub path: PathBuf,
    value: Value,
    data: Data,
    pub revision: u64,
    /// Set when the file on disk couldn't be read and was moved aside.
    pub load_problem: Option<String>,
    /// Set when the file couldn't be read *and* couldn't be moved aside (for example, another
    /// program has it locked). It may still hold the person's history, so it is never written
    /// over: changes stay in memory and every save reports this.
    write_blocked: Option<String>,
}

pub enum Commit {
    /// Saved (or unchanged). `save_error` is set if the change is kept but the file couldn't be written.
    Saved { revision: u64, changed: bool, save_error: Option<String> },
    /// Another window saved first: here is the newer data.
    Conflict { revision: u64, json: String },
}

impl Store {
    /// Reads the file, or starts empty if there is none. A file that can't be read is moved
    /// aside as data-unreadable-<time>.json (never overwritten) and the app starts fresh.
    pub fn open(path: PathBuf, stamp: &str) -> Store {
        let (value, data) = fresh();
        let mut store = Store { path, value, data, revision: 0, load_problem: None, write_blocked: None };
        let text = match read_with_retries(&store.path) {
            Ok(None) => return store, // first launch
            Ok(Some(text)) => text,
            Err(e) => {
                let why = format!(
                    "Blue Bit couldn't open its saved data ({e}). The file was left untouched, and changes won't be saved until Blue Bit is restarted."
                );
                store.load_problem = Some(why.clone());
                store.write_blocked = Some(why);
                return store;
            }
        };
        match parse(&text) {
            Ok((v, d)) => {
                store.value = v;
                store.data = d;
            }
            Err(why) => match set_aside(&store.path, stamp) {
                Ok(name) => {
                    store.load_problem = Some(format!(
                        "Blue Bit couldn't read its saved data ({why}), so it started a fresh file. The old file was kept as {name} in the same folder."
                    ));
                }
                Err(e) => {
                    let msg = format!(
                        "Blue Bit couldn't read its saved data ({why}) or move it aside ({e}). The file was left untouched, and changes won't be saved until Blue Bit is restarted."
                    );
                    store.load_problem = Some(msg.clone());
                    store.write_blocked = Some(msg);
                }
            },
        }
        store
    }

    /// The data as compact JSON, for a window to load.
    pub fn json(&self) -> String {
        self.value.to_string()
    }

    pub fn data(&self) -> &Data {
        &self.data
    }

    /// Replaces all data with `json` if `base` is the current revision.
    pub fn commit(&mut self, json: &str, base: u64) -> Result<Commit, String> {
        if base != self.revision {
            return Ok(Commit::Conflict { revision: self.revision, json: self.json() });
        }
        let (value, data) = parse(json).map_err(|why| format!("the change didn't match Blue Bit's format: {why}"))?;
        if value == self.value {
            return Ok(Commit::Saved { revision: self.revision, changed: false, save_error: None });
        }
        self.value = value;
        self.data = data;
        self.revision += 1;
        let save_error = match &self.write_blocked {
            Some(why) => Some(why.clone()),
            None => write_atomic(&self.path, &self.value).err(),
        };
        Ok(Commit::Saved { revision: self.revision, changed: true, save_error })
    }

    /// Writes the current data (used once at startup so a fresh file exists).
    pub fn save(&self) -> Result<(), String> {
        match &self.write_blocked {
            Some(why) => Err(why.clone()),
            None => write_atomic(&self.path, &self.value),
        }
    }
}

fn parse(text: &str) -> Result<(Value, Data), String> {
    let data = Data::check(text)?;
    let value: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    Ok((value, data))
}

fn fresh() -> (Value, Data) {
    parse(EMPTY).expect("the empty file is valid")
}

/// The file's text, or None if there is no file. Another program (antivirus, backup, a sync
/// tool) can hold the file for a moment at sign-in, so failed reads are retried for about 2 s.
fn read_with_retries(path: &Path) -> Result<Option<String>, String> {
    let mut last = String::new();
    for attempt in 0..10 {
        match fs::read(path) {
            Ok(bytes) => return decode_text(&bytes).map(Some),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => last = e.to_string(),
        }
        if attempt < 9 {
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    }
    Err(last)
}

/// The file as text. Blue Bit writes UTF-8, but a file edited by hand may have been saved with
/// a byte-order mark or as UTF-16 (Notepad's "Unicode", older PowerShell); those read fine too.
fn decode_text(bytes: &[u8]) -> Result<String, String> {
    let utf16 = |rest: &[u8], big_endian: bool| -> Result<String, String> {
        if rest.len() % 2 != 0 {
            return Err("the file is cut off".into());
        }
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|c| if big_endian { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) })
            .collect();
        String::from_utf16(&units).map_err(|e| e.to_string())
    };
    match bytes {
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8(rest.to_vec()).map_err(|e| e.to_string()),
        [0xFF, 0xFE, rest @ ..] => utf16(rest, false),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, true),
        _ => String::from_utf8(bytes.to_vec()).map_err(|e| e.to_string()),
    }
}

/// Moves the unreadable file to data-unreadable-<stamp>.json and returns that name.
fn set_aside(path: &Path, stamp: &str) -> Result<String, String> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let mut aside = dir.join(format!("data-unreadable-{stamp}.json"));
    let mut n = 2;
    while aside.exists() {
        aside = dir.join(format!("data-unreadable-{stamp}-{n}.json"));
        n += 1;
    }
    fs::rename(path, &aside).map_err(|e| e.to_string())?;
    Ok(aside.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
}

/// Writes pretty JSON (sorted keys, like the Mac app) to a temporary file next to `path`,
/// flushes it to disk, then renames it over the old file.
pub fn write_atomic(path: &Path, value: &Value) -> Result<(), String> {
    let dir = path.parent().ok_or("the data folder is missing")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!(".data-{}.tmp", std::process::id()));
    let result = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(text.as_bytes())?;
        f.write_all(b"\n")?;
        f.sync_all()?;
        drop(f);
        // On Windows, rename replaces an existing file (MoveFileExW with REPLACE_EXISTING).
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAC_DEMO: &str = include_str!("../../src/core/fixtures/mac-demo.json");
    const ONE_TASK: &str = r#"{"version":1,"days":{"2026-11-18":{"tasks":[{"id":"A20DF68D-F65C-4201-AC53-DC8E46EC3FBD","title":"a","stars":1,"done":true}],"edited":false}},"routines":[],"dayEndHour":4}"#;

    #[test]
    fn missing_file_starts_empty_without_a_problem() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path().join("data.json"), "x");
        assert!(s.load_problem.is_none());
        assert_eq!(s.revision, 0);
        assert!(Data::check(&s.json()).is_ok());
    }

    #[test]
    fn reads_the_mac_file_and_keeps_its_content() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        fs::write(&path, MAC_DEMO).unwrap();
        let s = Store::open(path, "x");
        assert!(s.load_problem.is_none());
        let a: Value = serde_json::from_str(MAC_DEMO).unwrap();
        let b: Value = serde_json::from_str(&s.json()).unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn unreadable_file_is_set_aside_not_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        fs::write(&path, "{ not json").unwrap();
        let s = Store::open(path.clone(), "2026-11-29T01-00-00Z");
        let problem = s.load_problem.clone().expect("a problem is reported");
        assert!(problem.contains("data-unreadable-2026-11-29T01-00-00Z.json"), "{problem}");
        let aside = dir.path().join("data-unreadable-2026-11-29T01-00-00Z.json");
        assert_eq!(fs::read_to_string(aside).unwrap(), "{ not json");
        assert!(!path.exists(), "nothing written until the first save");
        // A second damaged file the same second gets its own name.
        fs::write(&path, "[]").unwrap();
        let s2 = Store::open(path, "2026-11-29T01-00-00Z");
        assert!(s2.load_problem.unwrap().contains("-2.json"));
    }

    #[test]
    fn a_file_that_cant_be_opened_is_never_written_over() {
        // A folder where the file should be: reading fails (like a file another program has
        // locked), and nothing may replace it.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("history"), "keep me").unwrap();
        let mut s = Store::open(path.clone(), "x");
        assert!(s.load_problem.as_deref().unwrap().contains("left untouched"));
        assert!(s.save().is_err());
        match s.commit(ONE_TASK, 0).unwrap() {
            Commit::Saved { revision, save_error, .. } => {
                assert_eq!(revision, 1, "the change is kept in memory");
                assert!(save_error.unwrap().contains("won't be saved"));
            }
            Commit::Conflict { .. } => panic!(),
        }
        assert_eq!(fs::read_to_string(path.join("history")).unwrap(), "keep me");
    }

    #[cfg(unix)]
    #[test]
    fn an_unreadable_file_that_cant_be_moved_aside_is_never_written_over() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        fs::write(&path, "{ damaged").unwrap();
        // A read-only folder: the file can be read but not renamed or replaced.
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o555)).unwrap();
        let mut s = Store::open(path.clone(), "x");
        let problem = s.load_problem.clone().unwrap();
        assert!(problem.contains("left untouched"), "{problem}");
        let saved = s.commit(ONE_TASK, 0).unwrap();
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(saved, Commit::Saved { save_error: Some(_), .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "{ damaged");
    }

    #[test]
    fn reads_files_saved_with_a_byte_order_mark_or_as_utf16() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        let expected: Value = serde_json::from_str(ONE_TASK).unwrap();

        let mut bom = vec![0xEF, 0xBB, 0xBF];
        bom.extend_from_slice(ONE_TASK.as_bytes());
        fs::write(&path, &bom).unwrap();
        let s = Store::open(path.clone(), "x");
        assert!(s.load_problem.is_none());
        assert_eq!(serde_json::from_str::<Value>(&s.json()).unwrap(), expected);

        for big_endian in [false, true] {
            let mut bytes = if big_endian { vec![0xFE, 0xFF] } else { vec![0xFF, 0xFE] };
            for unit in ONE_TASK.encode_utf16() {
                bytes.extend_from_slice(&if big_endian { unit.to_be_bytes() } else { unit.to_le_bytes() });
            }
            fs::write(&path, &bytes).unwrap();
            let s = Store::open(path.clone(), "x");
            assert!(s.load_problem.is_none(), "UTF-16 big_endian={big_endian}");
            assert_eq!(serde_json::from_str::<Value>(&s.json()).unwrap(), expected);
        }
    }

    #[test]
    fn commits_need_the_current_revision() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        let mut s = Store::open(path.clone(), "x");
        match s.commit(ONE_TASK, 0).unwrap() {
            Commit::Saved { revision, changed, save_error } => {
                assert_eq!(revision, 1);
                assert!(changed);
                assert!(save_error.is_none());
            }
            Commit::Conflict { .. } => panic!("first commit should save"),
        }
        let on_disk: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(on_disk, serde_json::from_str::<Value>(ONE_TASK).unwrap());
        // A window still on revision 0 is told about revision 1.
        match s.commit(EMPTY, 0).unwrap() {
            Commit::Conflict { revision, json } => {
                assert_eq!(revision, 1);
                assert_eq!(serde_json::from_str::<Value>(&json).unwrap(), serde_json::from_str::<Value>(ONE_TASK).unwrap());
            }
            Commit::Saved { .. } => panic!("stale commit must be refused"),
        }
    }

    #[test]
    fn unchanged_commit_writes_nothing_and_keeps_the_revision() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = Store::open(dir.path().join("data.json"), "x");
        s.commit(ONE_TASK, 0).unwrap();
        match s.commit(ONE_TASK, 1).unwrap() {
            Commit::Saved { revision, changed, .. } => {
                assert_eq!(revision, 1);
                assert!(!changed);
            }
            Commit::Conflict { .. } => panic!(),
        }
    }

    #[test]
    fn invalid_commits_are_refused_and_change_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = Store::open(dir.path().join("data.json"), "x");
        assert!(s.commit(r#"{"version":1}"#, 0).is_err());
        assert_eq!(s.revision, 0);
        assert!(!dir.path().join("data.json").exists());
    }

    #[test]
    fn failed_write_keeps_the_change_and_reports_it() {
        let dir = tempfile::tempdir().unwrap();
        // A folder where the file should be makes the rename fail.
        let path = dir.path().join("data.json");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("keep"), "x").unwrap();
        let mut s = Store { path, ..Store::open(dir.path().join("other.json"), "x") };
        match s.commit(ONE_TASK, 0).unwrap() {
            Commit::Saved { revision, save_error, .. } => {
                assert_eq!(revision, 1);
                assert!(save_error.is_some());
            }
            Commit::Conflict { .. } => panic!(),
        }
        assert!(Data::check(&s.json()).unwrap().score("2026-11-18") == Some(10.0));
        let leftovers: Vec<_> = fs::read_dir(dir.path()).unwrap().filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(leftovers.is_empty(), "the temporary file is cleaned up");
    }

    #[test]
    fn written_file_is_pretty_with_sorted_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.json");
        let mut s = Store::open(path.clone(), "x");
        s.commit(ONE_TASK, 0).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("\n  \"dayEndHour\""));
        let day_end = text.find("\"dayEndHour\"").unwrap();
        let version = text.find("\"version\"").unwrap();
        assert!(day_end < version, "keys are sorted");
    }
}
