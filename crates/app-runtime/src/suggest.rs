//! Address suggestions from the mail already stored: who the user hears from
//! and writes to, best match first.

use std::cmp::Reverse;

use mail_agent_store::{Correspondent, normalize_for_search};

use crate::presentation::{Contact, is_external_sender};

/// Pick the people that match `query` and put the best first.
///
/// A match needs every word of the query to appear in the name or the address
/// (folded the way search folds text, so Persian and Arabic letters and digits
/// compare equal). A word that starts the name, a word of the name or the
/// address ranks above one that only appears inside it; within a rank the
/// person seen in more messages, then more recently, comes first.
pub(crate) fn rank(
    people: Vec<Correspondent>,
    query: &str,
    leave_out: Option<&str>,
    account_email: &str,
    limit: usize,
) -> Vec<Contact> {
    let needle = normalize_for_search(query);
    let words: Vec<&str> = needle.split(' ').filter(|word| !word.is_empty()).collect();

    let mut matched: Vec<(u8, Correspondent)> = people
        .into_iter()
        .filter(|person| leave_out.is_none_or(|own| !person.address.eq_ignore_ascii_case(own)))
        .filter_map(|person| {
            let name = normalize_for_search(person.name.as_deref().unwrap_or_default());
            let haystack = format!("{name} {}", person.address);
            if !words.iter().all(|word| haystack.contains(word)) {
                return None;
            }
            let tier = match words.first() {
                None => 0,
                Some(first) => u8::from(!starts_a_part(first, &name, &person.address)),
            };
            Some((tier, person))
        })
        .collect();

    matched.sort_by(|(left_tier, left), (right_tier, right)| {
        (
            left_tier,
            Reverse(left.messages),
            Reverse(left.last_at),
            &left.address,
        )
            .cmp(&(
                right_tier,
                Reverse(right.messages),
                Reverse(right.last_at),
                &right.address,
            ))
    });

    matched
        .into_iter()
        .take(limit)
        .map(|(_, person)| Contact {
            id: None,
            name: person
                .name
                .filter(|name| !name.trim().is_empty())
                .unwrap_or_else(|| person.address.clone()),
            external: Some(is_external_sender(&person.address, account_email)),
            email: person.address,
            title: None,
            company: None,
            directory: None,
        })
        .collect()
}

/// Whether `word` starts the name, a word of the name, the address or a part of
/// its local name (`first.last`, `first_last`, `first-last`).
fn starts_a_part(word: &str, name: &str, address: &str) -> bool {
    if name.starts_with(word) || address.starts_with(word) {
        return true;
    }
    let local = address.split('@').next().unwrap_or_default();
    name.split(' ')
        .chain(local.split(['.', '_', '-', '+']))
        .any(|part| part.starts_with(word))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(address: &str, name: Option<&str>, messages: u32, last_at: i64) -> Correspondent {
        Correspondent {
            address: address.to_owned(),
            name: name.map(str::to_owned),
            messages,
            last_at,
        }
    }

    fn addresses(contacts: &[Contact]) -> Vec<&str> {
        contacts
            .iter()
            .map(|contact| contact.email.as_str())
            .collect()
    }

    fn sample() -> Vec<Correspondent> {
        vec![
            person("d.sorensen@example.test", Some("Dana Sorensen"), 40, 900),
            person("mina@example.test", Some("Mina Karimi"), 5, 800),
            person("team@example.test", Some("Product Team"), 90, 950),
            person("someone@elsewhere.test", None, 2, 100),
        ]
    }

    #[test]
    fn a_partial_address_finds_the_person() {
        let found = rank(sample(), "d.sore", None, "me@example.test", 8);
        assert_eq!(addresses(&found), ["d.sorensen@example.test"]);
        assert_eq!(found[0].name, "Dana Sorensen");
    }

    #[test]
    fn every_word_must_match_in_any_order() {
        let found = rank(sample(), "sorensen dan", None, "me@example.test", 8);
        assert_eq!(addresses(&found), ["d.sorensen@example.test"]);
        assert!(rank(sample(), "mina sorensen", None, "me@example.test", 8).is_empty());
    }

    #[test]
    fn the_start_of_a_name_beats_a_match_in_the_middle() {
        let people = vec![
            person("amin@example.test", Some("Amin Rad"), 90, 900),
            person("mina@example.test", Some("Mina Karimi"), 1, 100),
        ];
        let found = rank(people, "min", None, "me@example.test", 8);
        assert_eq!(
            addresses(&found),
            ["mina@example.test", "amin@example.test"]
        );
    }

    #[test]
    fn a_frequent_person_comes_before_a_rare_one_and_then_the_newer() {
        let people = vec![
            person("a1@example.test", Some("Ann One"), 3, 100),
            person("a2@example.test", Some("Ann Two"), 3, 500),
            person("a3@example.test", Some("Ann Three"), 30, 50),
        ];
        let found = rank(people, "ann", None, "me@example.test", 8);
        assert_eq!(
            addresses(&found),
            ["a3@example.test", "a2@example.test", "a1@example.test"]
        );
    }

    #[test]
    fn an_empty_query_lists_the_most_frequent_people() {
        let found = rank(sample(), "  ", None, "me@example.test", 2);
        assert_eq!(
            addresses(&found),
            ["team@example.test", "d.sorensen@example.test"]
        );
    }

    #[test]
    fn the_account_itself_can_be_left_out_and_the_limit_applies() {
        let mut people = sample();
        people.push(person("ME@example.test", Some("Me"), 500, 999));
        let found = rank(people, "", Some("me@example.test"), "me@example.test", 8);
        assert!(!addresses(&found).contains(&"ME@example.test"));
        assert_eq!(rank(sample(), "", None, "me@example.test", 3).len(), 3);
    }

    #[test]
    fn persian_letters_and_digits_match_however_they_were_typed() {
        let people = vec![person("sara@example.test", Some("سارا احمدی"), 4, 10)];
        // Arabic yeh and kaf in the query against Persian letters stored.
        assert_eq!(
            rank(people.clone(), "احمدي", None, "me@example.test", 8).len(),
            1
        );
        assert_eq!(rank(people, "سارا", None, "me@example.test", 8).len(), 1);
    }

    #[test]
    fn a_person_without_a_name_is_shown_by_address_and_marked_external() {
        let found = rank(sample(), "elsewhere", None, "me@example.test", 8);
        assert_eq!(found[0].name, "someone@elsewhere.test");
        assert_eq!(found[0].external, Some(true));
        let local = rank(sample(), "mina", None, "me@example.test", 8);
        assert_eq!(local[0].external, Some(false));
    }
}
