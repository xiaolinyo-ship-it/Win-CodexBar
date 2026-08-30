//! Process-level single-instance guard.
//!
//! The Tauri single-instance plugin remains responsible for forwarding a
//! launch to the existing process. This guard closes the small Windows race
//! where the plugin's event window is not discoverable yet: a second process
//! must not initialize settings, tray, shortcuts, or provider state at all.

const INSTANCE_MUTEX_NAME: &str = "Local\\CodexBar.Desktop.SingleInstance.v1";

/// The guard key is intentionally independent of command-line arguments.
/// `codexbar.exe` and `codexbar.exe menubar` are the same application instance.
pub(crate) fn instance_key_for_args<I, S>(_args: I) -> &'static str
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    INSTANCE_MUTEX_NAME
}

#[cfg(windows)]
pub(crate) struct SingleInstanceGuard(windows::Win32::Foundation::HANDLE);

#[cfg(windows)]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        // The process is the mutex owner for its entire lifetime. Closing the
        // handle releases the named mutex during a normal shutdown.
        let _ = unsafe { windows::Win32::Foundation::CloseHandle(self.0) };
    }
}

/// Acquire the process guard before any application state or side effects are
/// initialized. A failure is fail-closed: launching without the guard could
/// recreate the duplicate tray/float-bar state this protects against.
#[cfg(windows)]
pub(crate) fn acquire() -> Option<SingleInstanceGuard> {
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::core::PCWSTR;

    let name = instance_key_for_args(std::env::args().skip(1));
    let wide_name: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let handle = unsafe { CreateMutexW(None, true, PCWSTR(wide_name.as_ptr())) }.ok()?;

    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        let _ = unsafe { windows::Win32::Foundation::CloseHandle(handle) };
        return None;
    }

    Some(SingleInstanceGuard(handle))
}

#[cfg(not(windows))]
pub(crate) fn acquire() -> Option<()> {
    Some(())
}

#[cfg(test)]
mod tests {
    use super::instance_key_for_args;

    #[test]
    fn launch_arguments_do_not_change_instance_key() {
        let plain = instance_key_for_args(std::iter::empty::<&str>());
        assert_eq!(plain, instance_key_for_args(["menubar"]));
        assert_eq!(plain, instance_key_for_args(["--tray-panel"]));
        assert_eq!(plain, instance_key_for_args(["usage", "-p", "claude"]));
    }
}
