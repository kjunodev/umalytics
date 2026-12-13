use super::*;

// Compare a smaller sample with the same seeds and with an independent bank.
#[test]
#[ignore = "manual timing and threshold comparison"]
fn compare_draft_sampling() {
    engine().unwrap();
    let mut build = input();
    build.field = Field::AverageLobby;
    build.target = 95;
    build.build.stats = Stats {
        speed: 1500,
        stamina: 800,
        pow: 1200,
        guts: 800,
        wiz: 1200,
    };
    for map in [
        "hanshin-2000-turf-inner",
        "morioka-1800-dirt",
        "nakayama-1600-turf-outer",
        "funabashi-1800-dirt",
        "tokyo-2100-dirt",
        "nakayama-2500-turf-inner",
        "kyoto-3000-turf-outer",
    ] {
        build.race.map_id = map.into();
        for (bank, seeds) in [(0, Some(128)), (0, None), (1, None)] {
            let mut request = build.clone();
            request.seeds = seeds;
            let result = run_bank(request, &AtomicBool::new(false), &|_| {}, bank).unwrap();
            println!(
                "DRAFT {map} {bank} {} {:?} {} {}",
                result.seeds, result.thresholds.joint, result.races, result.elapsed_ms
            );
        }
    }
}
