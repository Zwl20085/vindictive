//! Keeps the app's webviews (the board and quick capture) on the app's own
//! pages. A navigation to anything else - a link clicked in a task's body
//! without going through the opener, a script setting `location` - is
//! refused and logged; the page stays where it is. Links still open in the
//! browser through the opener plugin (`openExternal` in `src/api.ts`),
//! which is not a navigation of the webview.
//!
//! Allowed: the bundled pages (`tauri://localhost` on macOS and Linux,
//! `http(s)://tauri.localhost` on Windows) and, in a debug build, the dev
//! server from `build.devUrl`.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime, Url};

/// The guard, as a plugin so it covers the windows made from the config.
pub fn guard<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            let dev = cfg!(debug_assertions)
                .then(|| webview.app_handle().config().build.dev_url.clone())
                .flatten();
            let ok = is_app_url(url, dev.as_ref());
            if !ok {
                log::warn!("refused navigation of {} to {url}", webview.label());
            }
            ok
        })
        .build()
}

/// `url` is one of the app's own pages (`dev`: the dev server, if any).
pub fn is_app_url(url: &Url, dev: Option<&Url>) -> bool {
    let host = url.host_str();
    match url.scheme() {
        "tauri" => host == Some("localhost"),
        "http" | "https" if host == Some("tauri.localhost") => url.port().is_none(),
        "about" => url.as_str() == "about:blank",
        _ => dev.is_some_and(|d| same_origin(url, d)),
    }
}

fn same_origin(a: &Url, b: &Url) -> bool {
    a.scheme() == b.scheme()
        && a.host_str() == b.host_str()
        && a.port_or_known_default() == b.port_or_known_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn only_the_apps_own_pages_are_allowed() {
        let dev = url("http://localhost:1420");
        for ok in [
            "tauri://localhost/index.html",
            "http://tauri.localhost/capture.html",
            "https://tauri.localhost/",
            "about:blank",
        ] {
            assert!(is_app_url(&url(ok), None), "{ok}");
        }
        assert!(is_app_url(
            &url("http://localhost:1420/capture.html"),
            Some(&dev)
        ));
        for bad in [
            "https://example.org/",
            "http://localhost:1420/",
            "http://tauri.localhost.evil.example/",
            "http://tauri.localhost:8080/",
            "tauri://evil/",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,<h1>x</h1>",
            "about:srcdoc",
        ] {
            assert!(!is_app_url(&url(bad), None), "{bad}");
        }
        // The dev server only on its own port and scheme.
        assert!(!is_app_url(&url("http://localhost:1421/"), Some(&dev)));
        assert!(!is_app_url(&url("https://localhost:1420/"), Some(&dev)));
    }
}
