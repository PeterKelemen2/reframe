//! WebKitGTK's own switches for web features that it has but leaves off.

use std::ffi::{CStr, c_char, c_int, c_void};

use tauri::{Runtime, WebviewWindow};
use webkit2gtk::WebViewExt;
use webkit2gtk::glib::object::ObjectType;

const CORNER_SHAPE: &CStr = c"CSSCornerShape";

/// WebKitGTK 2.52 has the feature too, but takes the property and still draws round corners.
fn draws_corner_shape(version: &str) -> bool {
    let mut numbers = version
        .split('.')
        .map_while(|part| part.parse::<u32>().ok());
    (numbers.next(), numbers.next()) >= (Some(2), Some(54))
}

/// Turns `corner-shape` on, which the stylesheet asks for with `@supports`. Without it the corners
/// are round. Call it as soon as the window is built: a style that is read before is
/// not read again.
pub fn draw_smooth_corners<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    if !tauri::webview_version().is_ok_and(|version| draws_corner_shape(&version)) {
        return Ok(());
    }
    window.with_webview(|webview| {
        if let Some(settings) = webview.inner().settings() {
            enable(settings.as_ptr().cast(), CORNER_SHAPE);
        }
    })
}

/// The functions of WebKitGTK 2.42 and newer, `None` with an older one. They are looked up, not
/// linked: the app would not start without them.
struct Features {
    all: unsafe extern "C" fn() -> *mut c_void,
    count: unsafe extern "C" fn(*mut c_void) -> usize,
    get: unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void,
    free: unsafe extern "C" fn(*mut c_void),
    identifier: unsafe extern "C" fn(*mut c_void) -> *const c_char,
    set: unsafe extern "C" fn(*mut c_void, *mut c_void, c_int),
}

fn symbol(name: &CStr) -> Option<*mut c_void> {
    // SAFETY: a lookup by name in the libraries that are loaded.
    let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr()) };
    (!found.is_null()).then_some(found)
}

impl Features {
    fn find() -> Option<Self> {
        // SAFETY: the types are those of the functions in WebKitSettings.h and WebKitFeature.h.
        unsafe {
            Some(Self {
                all: std::mem::transmute::<*mut c_void, unsafe extern "C" fn() -> *mut c_void>(
                    symbol(c"webkit_settings_get_all_features")?,
                ),
                count: std::mem::transmute::<*mut c_void, unsafe extern "C" fn(*mut c_void) -> usize>(
                    symbol(c"webkit_feature_list_get_length")?,
                ),
                get: std::mem::transmute::<
                    *mut c_void,
                    unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void,
                >(symbol(c"webkit_feature_list_get")?),
                free: std::mem::transmute::<*mut c_void, unsafe extern "C" fn(*mut c_void)>(
                    symbol(c"webkit_feature_list_unref")?,
                ),
                identifier: std::mem::transmute::<
                    *mut c_void,
                    unsafe extern "C" fn(*mut c_void) -> *const c_char,
                >(symbol(c"webkit_feature_get_identifier")?),
                set: std::mem::transmute::<
                    *mut c_void,
                    unsafe extern "C" fn(*mut c_void, *mut c_void, c_int),
                >(symbol(c"webkit_settings_set_feature_enabled")?),
            })
        }
    }
}

/// `false` when this WebKitGTK does not have the feature. `settings`: a `WebKitSettings`.
fn enable(settings: *mut c_void, name: &CStr) -> bool {
    let Some(features) = Features::find() else {
        return false;
    };
    // SAFETY: the list owns its features and is freed after their last use.
    unsafe {
        let list = (features.all)();
        let found = (0..(features.count)(list))
            .map(|index| (features.get)(list, index))
            .find(|&feature| CStr::from_ptr((features.identifier)(feature)) == name);
        if let Some(feature) = found {
            (features.set)(settings, feature, 1);
        }
        (features.free)(list);
        found.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_engine_that_draws_smooth_corners_gets_them() {
        assert!(!draws_corner_shape("2.52.6"));
        assert!(draws_corner_shape("2.54.0"));
        assert!(draws_corner_shape("3.0.1"));
        assert!(!draws_corner_shape(""));
    }
}
