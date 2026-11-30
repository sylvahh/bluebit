//! "Open Blue Bit when you sign in", via the current user's Run key in the registry.
//!
//! Written here rather than with tauri-plugin-autostart: that plugin (through auto-launch 0.6)
//! writes the program path without quotes, and Windows then fails to start a program whose path
//! contains a space when arguments follow, which is exactly "...\Blue Bit\Blue Bit.exe --autostart".
//! See https://github.com/zzzgydi/auto-launch/issues/32.

/// Passed at sign-in, so Blue Bit starts quietly in the taskbar corner without opening its window.
pub const ARG: &str = "--autostart";

#[cfg(windows)]
mod imp {
    use windows_registry::CURRENT_USER;

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    /// Task Manager's Startup apps on/off switch. A value whose first byte is odd (usually
    /// 03) means the person turned Blue Bit off there; even (02, 06) or missing means on.
    const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    const NAME: &str = "Blue Bit";

    fn disabled_in_task_manager() -> bool {
        CURRENT_USER
            .open(APPROVED)
            .and_then(|k| k.get_value(NAME))
            .map(|v| v.first().is_some_and(|b| b & 1 == 1))
            .unwrap_or(false)
    }

    /// Clears Task Manager's "off" so turning the switch on really starts Blue Bit at sign-in.
    fn clear_task_manager_flag() -> Result<(), String> {
        if let Ok(key) = CURRENT_USER.options().read().write().open(APPROVED) {
            if key.get_value(NAME).is_ok() {
                key.remove_value(NAME).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    fn command() -> Result<String, String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        Ok(super::command_line(&exe.to_string_lossy()))
    }

    pub fn is_enabled() -> Result<bool, String> {
        let key = match CURRENT_USER.open(RUN) {
            Ok(k) => k,
            Err(_) => return Ok(false),
        };
        match key.get_string(NAME) {
            // Only "on" if it starts this copy of Blue Bit (an old install elsewhere doesn't
            // count) and Task Manager hasn't turned it off.
            Ok(value) => Ok(value == command()? && !disabled_in_task_manager()),
            Err(_) => Ok(false),
        }
    }

    pub fn set(enabled: bool) -> Result<bool, String> {
        let key = CURRENT_USER.create(RUN).map_err(|e| e.to_string())?;
        if enabled {
            key.set_string(NAME, command()?).map_err(|e| e.to_string())?;
        } else if key.get_string(NAME).is_ok() {
            key.remove_value(NAME).map_err(|e| e.to_string())?;
        }
        clear_task_manager_flag()?;
        is_enabled()
    }
}

#[cfg(not(windows))]
mod imp {
    // Development builds on other systems: there is nothing to set.
    pub fn is_enabled() -> Result<bool, String> {
        Ok(false)
    }

    pub fn set(_enabled: bool) -> Result<bool, String> {
        Err("this only works on Windows".into())
    }
}

pub use imp::{is_enabled, set};

/// The Run value: the program path in quotes, then the argument.
#[cfg_attr(not(windows), allow(dead_code))]
fn command_line(exe: &str) -> String {
    format!("\"{exe}\" {ARG}")
}

#[cfg(test)]
mod tests {
    #[test]
    fn path_with_spaces_is_quoted() {
        assert_eq!(
            super::command_line(r"C:\Users\Ada Lovelace\AppData\Local\Blue Bit\Blue Bit.exe"),
            r#""C:\Users\Ada Lovelace\AppData\Local\Blue Bit\Blue Bit.exe" --autostart"#
        );
    }
}
