use super::*;

#[test]
fn evolution_skills_keep_their_rarity_with_or_without_bundled_metadata() {
    assert_eq!(rarity(6), "evolution");
    let mut skills = [100101111, 202551, 100451, 900451].map(|id| Skill {
        id,
        name: String::new(),
        hp_recovery: false,
        rarity: "white".into(),
        icon_path: None,
    });
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skill-data");
    assert!(enrich_from(&mut skills, &dir).0);
    assert_eq!(skills[0].name, "Gluttonous Ruler");
    assert_eq!(skills[0].rarity, "evolution");
    assert_eq!(skills[1].rarity, "gold");
    assert_eq!(skills[2].rarity, "unique");
    assert_eq!(skills[3].rarity, "white");
}
