use eframe::Frame;
use raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowGeometry {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: f32,
    pub height: f32,
}

/// Read the current window geometry. Size is always available from egui;
/// position is available on X11, where applications may set their own position.
pub fn current_geometry(frame: &Frame, screen_size: egui::Vec2) -> WindowGeometry {
    let mut geometry = WindowGeometry {
        x: None,
        y: None,
        width: screen_size.x,
        height: screen_size.y,
    };

    #[cfg(target_os = "linux")]
    {
        if let (Ok(window_handle), Ok(display_handle)) =
            (frame.window_handle(), frame.display_handle())
        {
            if let (RawWindowHandle::Xlib(window), RawDisplayHandle::Xlib(display)) =
                (window_handle.as_raw(), display_handle.as_raw())
            {
                if let Some(display_ptr) = display.display {
                    if let Some(position) = xlib_position(
                        display_ptr.as_ptr() as *mut x11_dl::xlib::Display,
                        window.window as x11_dl::xlib::Window,
                    ) {
                        geometry.x = Some(position.0);
                        geometry.y = Some(position.1);
                    }
                }
            }
        }
    }

    geometry
}

#[cfg(target_os = "linux")]
fn xlib_position(
    display: *mut x11_dl::xlib::Display,
    window: x11_dl::xlib::Window,
) -> Option<(i32, i32)> {
    let xlib = x11_dl::xlib::Xlib::open().ok()?;
    let mut attributes: x11_dl::xlib::XWindowAttributes = unsafe { std::mem::zeroed() };
    let ok = unsafe { (xlib.XGetWindowAttributes)(display, window, &mut attributes) };
    if ok == 0 {
        return None;
    }
    let mut x = 0;
    let mut y = 0;
    let mut child = 0;
    let ok = unsafe {
        (xlib.XTranslateCoordinates)(
            display,
            window,
            attributes.root,
            0,
            0,
            &mut x,
            &mut y,
            &mut child,
        )
    };
    if ok == 0 {
        None
    } else {
        Some((x, y))
    }
}
