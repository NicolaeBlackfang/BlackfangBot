use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};

const ALPHANUMERIC: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

pub fn is_valid_name(name: &str) -> bool {
    let len = name.len();
    (3..=16).contains(&len)
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

pub fn validate_names(names: &[String]) -> Vec<String> {
    let mut errors = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (index, name) in names.iter().enumerate() {
        if !is_valid_name(name) {
            errors.push(format!(
                "Name #{} ({:?}) must be 3-16 letters, digits, or underscores.",
                index + 1,
                name
            ));
        }
        let key = name.to_ascii_lowercase();
        if !seen.insert(key) {
            errors.push(format!("Duplicate name: {name:?}."));
        }
    }
    errors
}

fn next_u64(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

pub fn random_names(count: usize, length: usize, existing: &[String]) -> Vec<String> {
    let seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x9e37_79b9_7f4a_7c15)
        ^ (std::process::id() as u64).wrapping_mul(0x2545_f491_4f6c_dd1d);
    random_names_with_seed(count, length, existing, seed)
}

pub fn random_names_with_seed(
    count: usize,
    length: usize,
    existing: &[String],
    seed: u64,
) -> Vec<String> {
    let mut state = if seed == 0 { 1 } else { seed };
    let mut used: HashSet<String> = existing
        .iter()
        .map(|name| name.to_ascii_lowercase())
        .collect();
    let mut generated = Vec::with_capacity(count);

    while generated.len() < count {
        let name: String = (0..length)
            .map(|_| {
                let index = (next_u64(&mut state) % ALPHANUMERIC.len() as u64) as usize;
                ALPHANUMERIC[index] as char
            })
            .collect();
        if used.insert(name.to_ascii_lowercase()) {
            generated.push(name);
        }
    }
    generated
}
