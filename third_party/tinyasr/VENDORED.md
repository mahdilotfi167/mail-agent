# Vendored TinyASR

- Source: <https://github.com/dkaraush/tinyasr>
- Commit: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-29)
- License: Apache-2.0, see `LICENSE`

Only `src/` and `LICENSE` are copied, unchanged. `Cargo.toml` is reduced to what
a Rust dependency needs.

Why a copy instead of a dependency:

- The only release on crates.io (0.1.0) was published before the relicense and
  is GPL-3.0-or-later, which this Apache-2.0 project cannot link.
- The git repository carries the model files and is more than 1 GB, too much
  for every fresh build to fetch.

To update, copy `src/` and `LICENSE` from a newer Apache-2.0 commit, change the
commit above, and check the model revision in `crates/voice/src/catalog.rs`:
model files are versioned with the library.

Switch to the crates.io package once an Apache-2.0 release is published there.
