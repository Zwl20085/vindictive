//! Moving a file to a name that must still be free. `std::fs::rename`
//! replaces an existing target on every platform, so a name checked free a
//! moment ago could be overwritten if another program (OneDrive bringing a
//! file in, the CLI) took it in between. `rename_no_replace` fails with
//! `ErrorKind::AlreadyExists` instead.
//!
//! - Windows: `MoveFileExW` without `MOVEFILE_REPLACE_EXISTING`.
//! - Elsewhere: a hard link to the new name (refused if it exists), then the
//!   old name is removed. On a filesystem without hard links the target is
//!   checked and a plain rename is used: best effort, as before.

use std::io;
use std::path::Path;

/// Move `from` to `to`, failing with `AlreadyExists` if `to` exists.
pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    imp::rename_no_replace(from, to)
}

#[cfg(windows)]
mod imp {
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    /// A plain rename on one volume: no `MOVEFILE_REPLACE_EXISTING`, and no
    /// `MOVEFILE_COPY_ALLOWED` (source and target share a folder tree).
    const NO_FLAGS: u32 = 0;

    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
    }

    fn wide(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().chain(Some(0)).collect()
    }

    pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
        let (from, to) = (wide(from), wide(to));
        // SAFETY: both buffers are NUL-terminated UTF-16 strings that live
        // until the call returns; MoveFileExW only reads them.
        let ok = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), NO_FLAGS) };
        if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::io;
    use std::path::Path;

    pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
        match std::fs::hard_link(from, to) {
            Ok(()) => std::fs::remove_file(from),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Err(e),
            Err(_) if to.symlink_metadata().is_ok() => Err(io::ErrorKind::AlreadyExists.into()),
            Err(_) => std::fs::rename(from, to),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_to_a_free_name_and_refuses_a_taken_one() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b, c) = (
            dir.path().join("a.md"),
            dir.path().join("b.md"),
            dir.path().join("c.md"),
        );
        std::fs::write(&a, "one").unwrap();
        std::fs::write(&b, "two").unwrap();
        let err = rename_no_replace(&a, &b).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::AlreadyExists, "{err}");
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "one");
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "two", "not replaced");
        rename_no_replace(&a, &c).unwrap();
        assert!(!a.exists());
        assert_eq!(std::fs::read_to_string(&c).unwrap(), "one");
    }

    #[test]
    fn a_missing_source_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let err = rename_no_replace(&dir.path().join("x"), &dir.path().join("y")).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::NotFound, "{err}");
    }
}
