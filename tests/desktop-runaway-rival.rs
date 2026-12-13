use super::*;
use uma_race_sim::sim::defs::RunningStyleEx;

#[test]
fn runaway_rival_is_opt_in_and_shared_by_single_and_draft_checks() {
    let e = engine().unwrap();
    let mut i = input();
    i.spot_struggle = true;
    i.build.running_style = 1;
    i.build.skills.push(SelectedSkill {
        id: RUNAWAY_SKILL,
        level: 1,
    });
    let course = validate(&i, e).unwrap();
    let mut json = serde_json::to_value(&i).unwrap();
    assert!(json.get("runaway_rival").is_none());
    let legacy: Input = serde_json::from_value(json.clone()).unwrap();
    assert!(!legacy.runaway_rival);
    let race = json.as_object_mut().unwrap().remove("race").unwrap();
    json["races"] = serde_json::json!([race]);
    let legacy_batch: MultiInput = serde_json::from_value(json.clone()).unwrap();
    assert!(!legacy_batch.runaway_rival);
    json["runaway_rival"] = true.into();
    let batch = batch_inputs(serde_json::from_value(json).unwrap(), e).unwrap();
    assert!(batch[0].runaway_rival);

    for field in [Field::AverageLobby, Field::Mirror, Field::Pacemaker] {
        let mut enabled = batch[0].clone();
        enabled.field = field;
        let configured = race_input(&enabled, &course);
        assert_eq!(configured.horses[1].running_style, 1);
        assert_eq!(configured.horses[1].skills.len(), 1);
        assert_eq!(configured.horses[1].skills[0].skill_id, RUNAWAY_SKILL);
        assert!(configured.horses[2..].iter().all(|h| h.skills.is_empty()));
        let mut sim = race::init(&configured, &e.data);
        tick::start(&mut sim);
        assert!(sim.horses[..2]
            .iter()
            .all(|h| h.horse_data.running_style_ex == RunningStyleEx::Oonige));
        enabled.runaway_rival = false;
        assert!(race_input(&enabled, &course).horses[1..]
            .iter()
            .all(|h| h.skills.is_empty()));
        enabled.runaway_rival = true;
        enabled.build.skills.clear();
        assert!(race_input(&enabled, &course).horses[1..]
            .iter()
            .all(|h| h.skills.is_empty()));
    }
}

#[test]
fn runaway_rival_allows_a_natural_spot_struggle_only_when_enabled() {
    let e = engine().unwrap();
    let mut i = input();
    i.build.running_style = 1;
    i.build.skills.push(SelectedSkill {
        id: RUNAWAY_SKILL,
        level: 1,
    });
    let course = validate(&i, e).unwrap();
    for (rival, struggle) in [(false, true), (true, false), (true, true)] {
        i.runaway_rival = rival;
        i.spot_struggle = struggle;
        let mut configured = race_input(&i, &course);
        let contested = (0..16).any(|index| {
            configured.random_seed = seed(index, 0);
            let mut sim = race::init(&configured, &e.data);
            tick::start(&mut sim);
            for _ in 0..600 {
                tick::step(&mut sim);
            }
            sim.horses[0].compete_top_count > 0
        });
        assert_eq!(contested, rival && struggle);
    }
}
