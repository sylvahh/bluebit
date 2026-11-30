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
    const NAME: &str = "Blue Bit";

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
            // Only "on" if it starts this copy of Blue Bit (an old install elsewhere doesn't count).
            Ok(value) => Ok(value == command()?),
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
