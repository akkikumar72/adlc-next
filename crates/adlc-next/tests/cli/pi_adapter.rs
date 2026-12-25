//! The Pi extension: its Node tests against a fake Pi API and a stand-in core, and the text
//! that setup installs.
use std::path::Path;

#[test]
fn pi_extension_forwards_to_the_core_and_applies_the_outage_rule() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../adapters/pi");
    assert_eq!(
        std::fs::read_to_string(folder.join("index.ts")).unwrap(),
        adlc_core::pi_install::EXTENSION
    );
    if adlc_conformance::test_env::skip_without_node("pi_extension_forwards_to_the_core") {
        return;
    }
    let output = adlc_conformance::core::isolated_command("node")
        .arg("--test")
        .arg(folder.join("test/extension.test.mjs"))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
}
