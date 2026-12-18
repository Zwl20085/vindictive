//! `vindictive-cli.exe`: the command-line front end, a console program
//! shipped beside the board's GUI exe (see `cli` and docs/CLI.md).

fn main() {
    std::process::exit(vindictive_lib::cli::main(std::env::args_os().collect()));
}
