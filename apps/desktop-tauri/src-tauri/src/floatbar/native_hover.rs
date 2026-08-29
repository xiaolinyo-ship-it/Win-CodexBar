//! Native hover controller for the detached FloatBar and account popup.
//!
//! The two surfaces are separate native windows, so a DOM pointer transition
//! cannot reliably describe the gap between them. On Windows this controller
//! samples the cursor and both native window rectangles from one state
//! machine, keeping the popup open while the cursor is over either window.

use std::time::Duration;

const POLL_INTERVAL: Duration = Duration::from_millis(100);
const HIDE_DELAY: Duration = Duration::from_millis(260);

#[cfg(windows)]
mod platform {
    use super::{HIDE_DELAY, POLL_INTERVAL};
    use raw_window_handle::HasWindowHandle;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::Instant;
    use tauri::{Manager, WebviewWindow};

    use super::super::window::{self, CODEX_ACCOUNTS_POPUP_LABEL, FLOATBAR_LABEL};

    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[derive(Debug, Default)]
    struct HoverState {
        hide_deadline: Option<Instant>,
        last_inside: Option<bool>,
        last_popup_visible: bool,
    }

    static APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();
    static HOVER_STATE: OnceLock<Arc<Mutex<HoverState>>> = OnceLock::new();
    static ACTIVE: AtomicBool = AtomicBool::new(false);
    static LOOP_RUNNING: AtomicBool = AtomicBool::new(false);

    pub fn install(app: &tauri::AppHandle) {
        let _ = APP_HANDLE.set(app.clone());
        let _ = HOVER_STATE.set(Arc::new(Mutex::new(HoverState::default())));
    }

    pub fn set_active(active: bool) {
        ACTIVE.store(active, Ordering::Release);
        if !active {
            if let Some(state) = HOVER_STATE.get()
                && let Ok(mut state) = state.lock()
            {
                *state = HoverState::default();
            }
            return;
        }
        ensure_loop();
    }

    fn ensure_loop() {
        if LOOP_RUNNING.swap(true, Ordering::AcqRel) {
            return;
        }
        let Some(app) = APP_HANDLE.get().cloned() else {
            LOOP_RUNNING.store(false, Ordering::Release);
            return;
        };
        let Some(state) = HOVER_STATE.get().cloned() else {
            LOOP_RUNNING.store(false, Ordering::Release);
            return;
        };

        tauri::async_runtime::spawn(async move {
            while ACTIVE.load(Ordering::Acquire) {
                tokio::time::sleep(POLL_INTERVAL).await;
                if !ACTIVE.load(Ordering::Acquire) {
                    break;
                }
                let app_for_tick = app.clone();
                let state_for_tick = state.clone();
                let _ = app.run_on_main_thread(move || tick(&app_for_tick, &state_for_tick));
            }
            LOOP_RUNNING.store(false, Ordering::Release);
            if ACTIVE.load(Ordering::Acquire) {
                ensure_loop();
            }
        });
    }

    fn tick(app: &tauri::AppHandle, shared_state: &Arc<Mutex<HoverState>>) {
        let Some(floatbar) = app.get_webview_window(FLOATBAR_LABEL) else {
            return;
        };
        let Some(cursor) = cursor_position() else {
            return;
        };
        let Some(floatbar_rect) = native_rect(&floatbar) else {
            return;
        };

        let popup = app.get_webview_window(CODEX_ACCOUNTS_POPUP_LABEL);
        let popup_visible = popup
            .as_ref()
            .is_some_and(|popup| popup.is_visible().unwrap_or(false));
        let popup_rect = popup.as_ref().and_then(native_rect);
        if popup_visible && let Err(error) = window::reposition_accounts_popup(app) {
            tracing::warn!(%error, "failed to keep native accounts popup anchored");
        }
        let inside = contains(floatbar_rect, cursor)
            || (popup_visible && popup_rect.is_some_and(|rect| contains(rect, cursor)));

        let now = Instant::now();
        let mut state = match shared_state.lock() {
            Ok(state) => state,
            Err(_) => return,
        };

        if state.last_inside != Some(inside) || state.last_popup_visible != popup_visible {
            tracing::info!(
                target: "codexbar::native_hover",
                cursor_x = cursor.x,
                cursor_y = cursor.y,
                floatbar_left = floatbar_rect.left,
                floatbar_top = floatbar_rect.top,
                floatbar_right = floatbar_rect.right,
                floatbar_bottom = floatbar_rect.bottom,
                popup_visible,
                popup_rect = ?popup_rect,
                inside,
                "native popup hover state changed"
            );
            state.last_inside = Some(inside);
            state.last_popup_visible = popup_visible;
        }

        if inside {
            state.hide_deadline = None;
            if !popup_visible && let Err(error) = window::show_accounts_popup(app) {
                tracing::warn!(%error, "failed to show native accounts popup");
            }
            return;
        }

        if !popup_visible {
            state.hide_deadline = None;
            return;
        }

        let deadline = state.hide_deadline.get_or_insert_with(|| now + HIDE_DELAY);
        if now >= *deadline {
            state.hide_deadline = None;
            if let Err(error) = window::hide_accounts_popup(app) {
                tracing::warn!(%error, "failed to hide native accounts popup");
            }
        }
    }

    fn native_rect(window: &WebviewWindow) -> Option<Rect> {
        let handle = window.window_handle().ok()?;
        let raw_window_handle::RawWindowHandle::Win32(handle) = handle.as_raw() else {
            return None;
        };
        let mut rect = Rect::default();
        if unsafe { get_window_rect(handle.hwnd.get(), &mut rect) } == 0 {
            return None;
        }
        Some(rect)
    }

    fn cursor_position() -> Option<Point> {
        let mut point = Point::default();
        if unsafe { GetCursorPos(&mut point) } == 0 {
            return None;
        }
        Some(point)
    }

    fn contains(rect: Rect, point: Point) -> bool {
        point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetCursorPos(point: *mut Point) -> i32;
        #[link_name = "GetWindowRect"]
        fn get_window_rect(hwnd: isize, rect: *mut Rect) -> i32;
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn native_hit_test_uses_half_open_rect() {
            let rect = Rect {
                left: 100,
                top: 200,
                right: 300,
                bottom: 400,
            };
            assert!(contains(rect, Point { x: 100, y: 200 }));
            assert!(contains(rect, Point { x: 299, y: 399 }));
            assert!(!contains(rect, Point { x: 300, y: 250 }));
            assert!(!contains(rect, Point { x: 250, y: 400 }));
        }
    }
}

#[cfg(windows)]
pub fn install(app: &tauri::AppHandle) {
    platform::install(app);
}

#[cfg(windows)]
pub fn set_active(active: bool) {
    platform::set_active(active);
}

#[cfg(not(windows))]
pub fn install(_app: &tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn set_active(_active: bool) {}
