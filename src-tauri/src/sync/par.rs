//! Order-preserving parallel map over a slice with scoped std threads, for
//! reading and parsing many tip files at once. No thread pool and no
//! dependency: a scan of a large folder spawns a handful of threads for its
//! duration, and small inputs run on the calling thread.

use std::num::NonZeroUsize;

/// Below this many items the work runs on the calling thread: spawning
/// threads costs more than it saves.
const MIN_PARALLEL: usize = 64;
/// Upper bound on worker threads, so a many-core machine does not open
/// dozens of files on a network or OneDrive folder at once.
const MAX_THREADS: usize = 8;

/// `items.iter().map(f).collect()`, spread over a few threads. The result
/// is in the order of `items`. A panic in `f` propagates to the caller.
pub fn map<T: Sync, U: Send>(items: &[T], f: impl Fn(&T) -> U + Sync) -> Vec<U> {
    let threads = std::thread::available_parallelism()
        .map(NonZeroUsize::get)
        .unwrap_or(1)
        .min(MAX_THREADS);
    if items.len() < MIN_PARALLEL || threads < 2 {
        return items.iter().map(f).collect();
    }
    let chunk = items.len().div_ceil(threads);
    let f = &f;
    std::thread::scope(|scope| {
        let handles: Vec<_> = items
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(f).collect::<Vec<U>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| match h.join() {
                Ok(part) => part,
                Err(panic) => std::panic::resume_unwind(panic),
            })
            .collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_order_for_small_and_large_inputs() {
        for n in [0, 1, 5, MIN_PARALLEL, 1000, 1001] {
            let items: Vec<usize> = (0..n).collect();
            let doubled = map(&items, |x| x * 2);
            assert_eq!(doubled, items.iter().map(|x| x * 2).collect::<Vec<_>>());
        }
    }

    #[test]
    #[should_panic(expected = "boom")]
    fn a_panic_in_a_worker_reaches_the_caller() {
        let items: Vec<usize> = (0..1000).collect();
        map(&items, |&x| if x == 999 { panic!("boom") } else { x });
    }
}
