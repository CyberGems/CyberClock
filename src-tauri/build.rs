use std::path::PathBuf;
use std::process::Command;

// Compile the OpenTaskbarSettings.cs helper (adapted from CyberLauncher —
// opens ms-settings:taskbar and, on Win10, navigates to the nested
// "Select which icons appear on the taskbar" page via UI Automation).
// The .exe lands in OUT_DIR only; lib.rs picks it up from there for dev
// runs via the CC_OPEN_TASKBAR_HELPER env.
//
// NOTE: the bundled copy shipped in src-tauri/bin/ is committed to the
// repo and is NOT regenerated here on purpose. csc output is not
// byte-deterministic (MVID/timestamps), so recopying it on every build
// would touch the mtime under tauri dev's file watcher and cause an
// infinite rebuild loop. To refresh the committed helper after editing
// OpenTaskbarSettings.cs, compile it once manually:
//   csc /nologo /target:winexe /out:src-tauri/bin\open-taskbar-settings.exe ^
//      /r:"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationClient.dll" ^
//      /r:"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationTypes.dll" ^
//      src-tauri\OpenTaskbarSettings.cs
fn build_open_taskbar_helper() {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let cs_path = manifest_dir.join("OpenTaskbarSettings.cs");
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let target_exe = out_dir.join("open-taskbar-settings.exe");

    let csc = PathBuf::from(r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe");
    let framework = csc.parent().unwrap().to_path_buf();

    if !csc.exists() {
        // No .NET Framework compiler (e.g. non-Windows CI): build without
        // the helper — the Rust command falls back to ms-settings:taskbar
        // (dev) and uses the committed copy in bin/ when packaged.
        println!("cargo:warning=csc.exe not found; open-taskbar-settings helper will not be built (runtime falls back to ms-settings:taskbar)");
        return;
    }

    let status = Command::new(&csc)
        .arg("/nologo")
        .arg("/target:winexe")
        .arg(format!("/out:{}", target_exe.to_str().unwrap()))
        .arg(format!(
            "/r:{}",
            framework
                .join(r"WPF\UIAutomationClient.dll")
                .to_str()
                .unwrap()
        ))
        .arg(format!(
            "/r:{}",
            framework
                .join(r"WPF\UIAutomationTypes.dll")
                .to_str()
                .unwrap()
        ))
        .arg(cs_path.to_str().unwrap())
        .status()
        .expect("failed to spawn csc.exe");

    if !status.success() {
        panic!("csc.exe failed to compile OpenTaskbarSettings.cs");
    }

    println!(
        "cargo:rustc-env=CC_OPEN_TASKBAR_HELPER={}",
        target_exe.to_str().unwrap()
    );
    // Rebuild when the source changes.
    println!("cargo:rerun-if-changed=OpenTaskbarSettings.cs");
}

// Copy the native-notification strings from the app's own catalogs into a
// generated Rust module.
//
// The backend sends Windows notifications ("Alarm", the clock-drift warning)
// before any window is open, so it cannot ask the renderer. Writing the six
// translations a second time in Rust would be a list of languages to keep in
// sync; generating them from `src/shared/locales/*.json` keeps the catalogs
// as the only source of truth. The language codes come from languages.json.
fn generate_notification_strings() {
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let shared = manifest_dir.join("..").join("src").join("shared");
    let registry_path = shared.join("languages.json");
    println!("cargo:rerun-if-changed={}", registry_path.display());

    let registry: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&registry_path).unwrap())
            .expect("languages.json is not valid JSON");
    let codes: Vec<String> = registry["languages"]
        .as_array()
        .expect("languages.json has no languages array")
        .iter()
        .map(|language| language["code"].as_str().unwrap().to_string())
        .collect();

    let mut rows = String::new();
    for code in &codes {
        let path = shared.join("locales").join(format!("{code}.json"));
        println!("cargo:rerun-if-changed={}", path.display());
        let catalog: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(&path).unwrap_or_else(|_| panic!("missing {}", path.display())),
        )
        .unwrap_or_else(|_| panic!("{} is not valid JSON", path.display()));
        let alarm_word = catalog["alarms.notice.title"]
            .as_str()
            .unwrap_or("Alarm");
        let alarm = catalog["notifications.alarmFallbackBody"]
            .as_str()
            .unwrap_or("CyberClock alarm");
        let drift = catalog["notifications.clockDriftBody"]
            .as_str()
            .unwrap_or("The system time seems wrong: off by {drift}. Sync your Windows clock.");
        rows.push_str(&format!(
            "    ({code:?}, {alarm_word:?}, {alarm:?}, {drift:?}),\n"
        ));
    }

    let source = format!(
        "// Generated from src/shared/locales/*.json by build.rs. Do not edit.\n\
         /// (language code, localized \"Alarm\" word, fallback alarm body, drift body)\n\
         pub const NOTIFICATION_STRINGS: &[(&str, &str, &str, &str)] = &[\n{rows}];\n"
    );
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("notification_strings.rs");
    std::fs::write(out, source).expect("cannot write generated notification strings");
}

fn main() {
    build_open_taskbar_helper();
    generate_notification_strings();
    tauri_build::build()
}
