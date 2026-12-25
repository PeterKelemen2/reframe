//! The config and webview data folders under the identifier that Reframe had up to 0.12.0,
//! moved to the current identifier's names at the start. A move is a rename inside one folder,
//! so it is done whole or not at all: nothing is copied or deleted.

use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

const OLD_IDENTIFIER: &str = "org.reframe.desktop";

/// WebView2 can hold its folder open for a moment after the app that used it has ended.
const BUSY_WAITS: [Duration; 50] = [Duration::from_millis(100); 50];

/// Call before anything reads a setting or makes a folder under the new name: a folder that
/// is there is never replaced.
pub fn move_to(identifier: &str) {
    let waits: &[Duration] = if cfg!(windows) { &BUSY_WAITS } else { &[] };
    // Where Tauri puts the app's config folder and its webview's data folder.
    let parents = [dirs::config_dir(), dirs::data_local_dir()];
    for parent in parents.into_iter().flatten() {
        let rename = |from: &Path, to: &Path| fs::rename(from, to);
        if let Some(line) = move_folder(&parent, identifier, waits, rename) {
            crate::backend::log(&line);
        }
    }
}

/// Moves the old folder inside `parent`. The answer is the log line, `None` when there was
/// nothing to do.
fn move_folder(
    parent: &Path,
    identifier: &str,
    waits: &[Duration],
    mut rename: impl FnMut(&Path, &Path) -> io::Result<()>,
) -> Option<String> {
    let old = parent.join(OLD_IDENTIFIER);
    let new = parent.join(identifier);
    let failed = |why: &dyn std::fmt::Display| {
        Some(format!(
            "could not move {} to {}, so the app starts with the defaults: {why}",
            old.display(),
            new.display()
        ))
    };
    // A link counts as there, also one that leads nowhere.
    match fs::symlink_metadata(&new) {
        Ok(_) => return None,
        Err(error) if error.kind() != io::ErrorKind::NotFound => return failed(&error),
        Err(_) => {}
    }
    match fs::metadata(&old) {
        Ok(found) if found.is_dir() => {}
        Ok(_) => return failed(&"it is not a folder"),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return failed(&error),
        // Moved, the app would find a link where it makes its folder, and would not start.
        Err(_) if fs::symlink_metadata(&old).is_ok() => {
            return failed(&"it is a link to a folder that is not there");
        }
        Err(_) => return None,
    }
    let mut waits = waits.iter();
    loop {
        let Err(error) = rename(&old, &new) else {
            return Some(format!("moved {} to {}", old.display(), new.display()));
        };
        // Another start of the app moved it in the meantime.
        let gone =
            fs::symlink_metadata(&old).is_err_and(|error| error.kind() == io::ErrorKind::NotFound);
        if gone || fs::symlink_metadata(&new).is_ok() {
            return None;
        }
        match waits.next() {
            Some(wait) if is_busy(&error) => std::thread::sleep(*wait),
            _ => return failed(&error),
        }
    }
}

/// Windows refuses to rename a folder with an open file in it: access denied (5) or a sharing
/// violation (32).
fn is_busy(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::PermissionDenied || error.raw_os_error() == Some(32)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    const NEW: &str = "hu.petidev.reframe.desktop";
    const WAITS: [Duration; 3] = [Duration::from_millis(1); 3];

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir()
                .join(format!("reframe-old-folders-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Folder(path)
        }

        fn old(&self) -> PathBuf {
            self.0.join(OLD_IDENTIFIER)
        }

        fn new_name(&self) -> PathBuf {
            self.0.join(NEW)
        }

        fn fill(path: &Path, text: &str) {
            fs::create_dir_all(path.join("sub")).unwrap();
            fs::write(path.join("sub").join("file"), text).unwrap();
        }

        fn run(&self) -> Option<String> {
            move_folder(&self.0, NEW, &[], |from, to| fs::rename(from, to))
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn read(folder: &Path) -> String {
        fs::read_to_string(folder.join("sub").join("file")).unwrap()
    }

    fn there(path: &Path) -> bool {
        fs::symlink_metadata(path).is_ok()
    }

    #[test]
    fn the_old_folder_gets_the_new_name_with_its_files() {
        let folder = Folder::new("move");
        Folder::fill(&folder.old(), "mine");
        let line = folder.run().unwrap();
        assert!(line.starts_with("moved "), "{line}");
        assert_eq!(read(&folder.new_name()), "mine");
        assert!(!there(&folder.old()));
    }

    #[test]
    fn a_folder_under_the_new_name_is_never_replaced() {
        let folder = Folder::new("both");
        Folder::fill(&folder.old(), "old");
        fs::create_dir(folder.new_name()).unwrap();
        assert_eq!(folder.run(), None);
        assert_eq!(read(&folder.old()), "old");
        assert_eq!(fs::read_dir(folder.new_name()).unwrap().count(), 0);
    }

    #[test]
    fn nothing_is_made_when_there_is_no_old_folder() {
        let folder = Folder::new("none");
        assert_eq!(folder.run(), None);
        assert!(!there(&folder.new_name()));
        Folder::fill(&folder.new_name(), "new");
        assert_eq!(folder.run(), None);
        assert_eq!(read(&folder.new_name()), "new");
        let missing = folder.0.join("no-such-parent");
        assert_eq!(
            move_folder(&missing, NEW, &[], |_, _| panic!("nothing to move")),
            None
        );
    }

    #[test]
    fn a_file_under_the_old_name_stays_and_is_reported() {
        let folder = Folder::new("file");
        fs::write(folder.old(), "x").unwrap();
        let line = folder.run().unwrap();
        assert!(line.contains("it is not a folder"), "{line}");
        assert!(there(&folder.old()) && !there(&folder.new_name()));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_folder_moves_as_a_link() {
        let folder = Folder::new("link");
        Folder::fill(&folder.0.join("dotfiles"), "linked");
        std::os::unix::fs::symlink("dotfiles", folder.old()).unwrap();
        assert!(folder.run().unwrap().starts_with("moved "));
        assert_eq!(
            fs::read_link(folder.new_name()).unwrap(),
            Path::new("dotfiles")
        );
        assert_eq!(read(&folder.new_name()), "linked");
        assert!(!there(&folder.old()));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_nowhere_stays_and_is_reported() {
        let folder = Folder::new("dangling");
        std::os::unix::fs::symlink("unmounted", folder.old()).unwrap();
        let line = folder.run().unwrap();
        assert!(line.contains("a link to a folder"), "{line}");
        assert!(there(&folder.old()) && !there(&folder.new_name()));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_nowhere_under_the_new_name_stays() {
        let folder = Folder::new("dangling-new");
        Folder::fill(&folder.old(), "old");
        std::os::unix::fs::symlink("unmounted", folder.new_name()).unwrap();
        assert_eq!(folder.run(), None);
        assert_eq!(read(&folder.old()), "old");
    }

    #[test]
    fn a_move_that_is_refused_keeps_the_old_folder_and_says_why() {
        let folder = Folder::new("refused");
        Folder::fill(&folder.old(), "old");
        let mut tries = 0;
        let line = move_folder(&folder.0, NEW, &WAITS, |_, _| {
            tries += 1;
            Err(io::Error::other("another file system"))
        })
        .unwrap();
        assert_eq!(tries, 1);
        assert!(line.contains("another file system"), "{line}");
        assert!(line.contains("starts with the defaults"), "{line}");
        assert_eq!(read(&folder.old()), "old");
        assert!(!there(&folder.new_name()));
    }

    #[test]
    fn a_folder_in_use_is_tried_again() {
        for busy in [
            io::Error::from(io::ErrorKind::PermissionDenied),
            io::Error::from_raw_os_error(32),
        ] {
            let folder = Folder::new("busy");
            Folder::fill(&folder.old(), "old");
            let mut errors = vec![io::Error::from(io::ErrorKind::PermissionDenied), busy];
            let line = move_folder(&folder.0, NEW, &WAITS, |from, to| match errors.pop() {
                Some(error) => Err(error),
                None => fs::rename(from, to),
            })
            .unwrap();
            assert!(line.starts_with("moved "), "{line}");
            assert_eq!(read(&folder.new_name()), "old");
        }
    }

    #[test]
    fn a_folder_that_stays_in_use_is_given_up() {
        let folder = Folder::new("held");
        Folder::fill(&folder.old(), "old");
        let mut tries = 0;
        let line = move_folder(&folder.0, NEW, &WAITS, |_, _| {
            tries += 1;
            Err(io::Error::from(io::ErrorKind::PermissionDenied))
        })
        .unwrap();
        assert_eq!(tries, 1 + WAITS.len());
        assert!(line.contains("starts with the defaults"), "{line}");
        assert_eq!(read(&folder.old()), "old");
    }

    #[test]
    fn a_folder_that_another_start_moved_is_not_an_error() {
        let folder = Folder::new("raced");
        Folder::fill(&folder.old(), "old");
        let line = move_folder(&folder.0, NEW, &WAITS, |from, to| {
            fs::rename(from, to).unwrap();
            fs::rename(from, to)
        });
        assert_eq!(line, None);
        assert_eq!(read(&folder.new_name()), "old");
    }

    #[test]
    fn starts_at_the_same_moment_move_the_folder_once() {
        for round in 0..50 {
            let folder = Folder::new(&format!("same-moment-{round}"));
            Folder::fill(&folder.old(), "old");
            let lines: Vec<_> = std::thread::scope(|scope| {
                let starts: Vec<_> = (0..4).map(|_| scope.spawn(|| folder.run())).collect();
                starts
                    .into_iter()
                    .filter_map(|start| start.join().unwrap())
                    .collect()
            });
            // Windows renames the folder that a start has opened, so a later start's move finds it
            // under the new name already and succeeds too.
            let told = if cfg!(windows) { 1..=4 } else { 1..=1 };
            assert!(told.contains(&lines.len()), "{lines:?}");
            assert!(
                lines.iter().all(|line| line.starts_with("moved ")),
                "{lines:?}"
            );
            assert_eq!(read(&folder.new_name()), "old");
            assert!(!there(&folder.old()));
        }
    }

    #[test]
    fn the_installers_keep_the_names_that_an_update_depends_on() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], NEW);
        // Without it Tauri takes the identifier's second part, and the installers would look
        // for an earlier install under another registry key.
        assert_eq!(config["bundle"]["publisher"], "reframe");
    }

    #[test]
    fn the_uninstaller_removes_the_old_folders() {
        let hooks = include_str!("../windows/hooks.nsh");
        for parent in ["$APPDATA", "$LOCALAPPDATA"] {
            let line = format!(r#"RmDir /r "{parent}\{OLD_IDENTIFIER}""#);
            assert!(hooks.contains(&line), "{line}");
        }
    }
}
