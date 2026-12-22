use std::{env, fs, path::Path};

fn main() {
    let out_dir = env::var("OUT_DIR").expect("OUT_DIR");
    let root = Path::new("src").join("contract");
    let chunks = [
        "exploration.rs",
        "gameplay.rs",
        "economy.rs",
        "social_governance.rs",
        "events_progression.rs",
        "marketplace_analytics.rs",
    ];

    let mut methods = String::new();
    for chunk in chunks {
        let path = root.join(chunk);
        println!("cargo:rerun-if-changed={}", path.display());
        methods.push_str(&fs::read_to_string(&path).expect("read contract chunk"));
        methods.push('\n');
    }

    let generated =
        format!("#[soroban_sdk::contractimpl]\nimpl NebulaNomadContract {{\n{methods}}}\n");
    fs::write(Path::new(&out_dir).join("contract_methods.rs"), generated)
        .expect("write generated contract methods");
}
