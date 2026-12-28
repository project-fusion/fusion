//! Contests in a shared memory, and how each one ends.

use fusion_cortex_core::{Error, Id};

use super::{by, refused, replaced_by, shared, states, three, with_organizations};
use crate::{
    graph::Reading,
    store::{postgres::Postgres, Store},
    Episode, Fact, Scope, Trust,
};

#[tokio::test]
async fn only_a_facts_owner_supersedes_it_and_a_contest_ends_when_resolved() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let first = by("alice", "web", "deploys are on Fridays");
        store.record(&first).await.unwrap();
        let original = Fact::new("deploys are on Fridays", vec![first.id], 0.8);
        store.assert_fact(&original, None).await.unwrap();

        let theirs = by("bob", "web", "deploys are on Thursdays");
        store.record(&theirs).await.unwrap();
        let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
        store
            .assert_fact(&challenge, Some(original.id))
            .await
            .unwrap();
        let held = store.fact(original.id).await.unwrap().unwrap();
        assert_eq!(
            held.superseded_by, None,
            "another person cannot supersede it"
        );
        let contesting = store.fact(challenge.id).await.unwrap().unwrap();
        assert_eq!(contesting.contests, Some(original.id), "they contest it");
        assert!(!store.supersede(original.id, challenge.id).await.unwrap());

        let again = by("alice", "web", "deploys are on Mondays now");
        store.record(&again).await.unwrap();
        let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
        store
            .assert_fact(&correction, Some(original.id))
            .await
            .unwrap();
        let replaced = store.fact(original.id).await.unwrap().unwrap();
        assert_eq!(replaced.superseded_by, Some(correction.id), "its owner can");

        assert!(store.resolve(correction.id, challenge.id).await.unwrap());
        let ended = store.fact(challenge.id).await.unwrap().unwrap();
        assert_eq!(ended.superseded_by, Some(correction.id));
        assert!(!store.resolve(correction.id, challenge.id).await.unwrap());
    })
    .await;
}

#[tokio::test]
async fn a_contest_settled_between_two_people_stays_settled_once_both_accounts_are_deleted() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
        let (said, second) = states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
        assert!(store.resolve(second, first).await.unwrap());

        let (_, third) = states(&store, "alice", "the build is nightly", None).await;
        let (heard, fourth) = states(&store, "bob", "the build is hourly", Some(third)).await;
        store.confirm(fourth, "carol").await.unwrap();
        assert_eq!(replaced_by(&store, third).await, Some(fourth));

        // One person's own correction, which nobody decided.
        let (_, before) = states(&store, "bob", "the review takes a day", None).await;
        let (again, after) = states(&store, "bob", "the review takes a week", Some(before)).await;
        assert_eq!(replaced_by(&store, before).await, Some(after));

        for account in ["alice", "bob"] {
            store
                .relabel(account, crate::DELETED_ACCOUNT)
                .await
                .unwrap();
        }
        for episode in [said, heard, again] {
            store.set_trust(episode, Trust::Untrusted).await.unwrap();
        }
        assert_eq!(
            replaced_by(&store, first).await,
            Some(second),
            "a resolved contest stays resolved"
        );
        assert_eq!(store.fact(second).await.unwrap().unwrap().contests, None);
        assert_eq!(
            replaced_by(&store, before).await,
            None,
            "a deleted person's own earlier fact still comes back"
        );
        assert_eq!(
            store.fact(after).await.unwrap().unwrap().contests,
            Some(before)
        );
        // Carol's yes still vouches for the fourth, so its trust is taken
        // too before its line is read again.
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {}.facts SET trust = 'untrusted' WHERE id = $1",
            organizations[0].schema
        )))
        .bind(fourth.0)
        .execute(admin.pool())
        .await
        .unwrap();
        let mut transaction = store.write().await.unwrap();
        let (revived, _) = store
            .unsupersede(&mut transaction, &[fourth.0])
            .await
            .unwrap();
        transaction.commit().await.unwrap();
        assert_eq!(revived, Vec::<uuid::Uuid>::new(), "nor is a confirmed one");
    })
    .await;
}

#[tokio::test]
async fn a_settled_contest_passes_over_a_deleted_fact_and_ends_with_the_one_that_stood() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
        let (_, second) = states(&store, "alice", "deploys are on Mondays", Some(first)).await;
        let (said, third) = states(&store, "bob", "deploys are on Thursdays", Some(second)).await;
        assert!(store.resolve(third, second).await.unwrap());
        for account in ["alice", "bob"] {
            store
                .relabel(account, crate::DELETED_ACCOUNT)
                .await
                .unwrap();
        }

        // The fact between goes, and the decision now holds the first.
        assert!(store.delete_fact(second).await.unwrap());
        assert_eq!(replaced_by(&store, first).await, Some(third));
        store.set_trust(said, Trust::Untrusted).await.unwrap();
        assert_eq!(replaced_by(&store, first).await, Some(third));

        // The one that stood goes, and so does the decision.
        assert!(store.delete_fact(third).await.unwrap());
        assert_eq!(replaced_by(&store, first).await, None, "current again");
        let settled: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT settled FROM {}.facts WHERE id = $1",
            organizations[0].schema
        )))
        .bind(first.0)
        .fetch_one(admin.pool())
        .await
        .unwrap();
        assert!(!settled, "a later correction of it is nobody's decision");
    })
    .await;
}

#[tokio::test]
async fn a_contest_settled_between_two_facts_of_one_owner_stays_settled_as_trust_falls() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        // Alice said one, a page she read said the other, and Bob
        // confirmed the page's. Then his yes is taken back.
        let trusted = written(&store, "alice", "deploys are on Fridays", Trust::Workspace).await;
        let rumor = written(&store, "alice", "deploys are on Sundays", Trust::Untrusted).await;
        assert!(store.contest(rumor, trusted).await.unwrap());
        let yes = store.confirm(rumor, "bob").await.unwrap();
        assert_eq!(replaced_by(&store, trusted).await, Some(rumor));
        store.forget_episode(yes).await.unwrap();
        let held = store.fact(rumor).await.unwrap().unwrap();
        assert_eq!((held.trust, held.contests), (Trust::Untrusted, None));
        assert_eq!(
            replaced_by(&store, trusted).await,
            Some(rumor),
            "Bob decided, and only a person undoes it"
        );

        // Two people quoted through one source, whose facts it owns.
        let source = "source:fusion-work";
        let first = written(&store, source, "the build is nightly", Trust::Workspace).await;
        let said = Episode::new("the build is hourly", Id::new())
            .within(Scope::Project("web".to_owned()))
            .trusted(Trust::Workspace)
            .by(source);
        store.record(&said).await.unwrap();
        let second = Fact::new("the build is hourly", vec![said.id], 0.8);
        store.assert_fact(&second, None).await.unwrap();
        assert!(store.contest(second.id, first).await.unwrap());
        assert!(store.resolve(second.id, first).await.unwrap());
        store.set_trust(said.id, Trust::Untrusted).await.unwrap();
        assert_eq!(replaced_by(&store, first).await, Some(second.id));
        assert_eq!(
            store.fact(second.id).await.unwrap().unwrap().trust,
            Trust::Untrusted
        );
    })
    .await;
}

#[tokio::test]
async fn a_sources_fact_confirmed_keeps_its_contest_and_stays_below_people() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        let stated = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
        store.assert_fact(&stated, None).await.unwrap();

        let quoted = Episode::new("a merged PR says deploys are on Sundays", Id::new())
            .within(Scope::Project("web".to_owned()))
            .trusted(Trust::Untrusted)
            .by("source:fusion-work");
        store.record(&quoted).await.unwrap();
        let mut rumor = Fact::new("deploys are on Sundays", vec![quoted.id], 0.5);
        rumor.contests = Some(stated.id);
        store.assert_fact(&rumor, None).await.unwrap();
        assert_eq!(
            store.owner(rumor.id).await.unwrap().as_deref(),
            Some("source:fusion-work")
        );
        assert_eq!(store.owner(Id::new()).await.unwrap(), None);

        store.confirm(rumor.id, "bob").await.unwrap();
        let confirmed = store.fact(rumor.id).await.unwrap().unwrap();
        assert_eq!(
            confirmed.trust,
            Trust::Workspace,
            "a person's yes lifts a source's fact to workspace, never to person"
        );
        assert_eq!(
            confirmed.contests,
            Some(stated.id),
            "it still only contests"
        );
        let standing = store.fact(stated.id).await.unwrap().unwrap();
        assert_eq!(
            standing.superseded_by, None,
            "confirming a source's fact does not replace what a person stated"
        );

        assert!(
            store.resolve(rumor.id, stated.id).await.unwrap(),
            "a resolve settles it"
        );
        let settled = store.fact(stated.id).await.unwrap().unwrap();
        assert_eq!(settled.superseded_by, Some(rumor.id));
    })
    .await;
}

#[tokio::test]
async fn a_contest_found_later_is_recorded_once_never_back_and_never_across_scopes() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let said = by("alice", "web", "the addendum is signed");
        store.record(&said).await.unwrap();
        let signed = Fact::new("the addendum is signed", vec![said.id], 0.8);
        store.assert_fact(&signed, None).await.unwrap();
        let again = by("alice", "web", "the addendum is not signed yet");
        store.record(&again).await.unwrap();
        let unsigned = Fact::new("the addendum is not signed yet", vec![again.id], 0.8);
        store.assert_fact(&unsigned, None).await.unwrap();
        let elsewhere = by("carol", "api", "the addendum is signed");
        store.record(&elsewhere).await.unwrap();
        let other = Fact::new("the addendum is signed", vec![elsewhere.id], 0.8);
        store.assert_fact(&other, None).await.unwrap();

        assert!(
            !store.contest(unsigned.id, other.id).await.unwrap(),
            "another scope"
        );
        assert!(store.contest(unsigned.id, signed.id).await.unwrap());
        assert!(
            !store.contest(signed.id, unsigned.id).await.unwrap(),
            "never back"
        );
        assert!(
            !store.contest(unsigned.id, signed.id).await.unwrap(),
            "once"
        );
        let later = store.fact(unsigned.id).await.unwrap().unwrap();
        assert_eq!(later.contests, Some(signed.id));
        assert_eq!(later.superseded_by, None, "a contest replaces neither");
        let earlier = store.fact(signed.id).await.unwrap().unwrap();
        assert_eq!((earlier.contests, earlier.superseded_by), (None, None));
        let log = store.changes(0, 100).await.unwrap();
        assert_eq!(log.last().unwrap().kind, "fact.contested");
    })
    .await;
}

#[tokio::test]
async fn contests_of_names_both_sides_of_each_open_contest() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, x) = three(&store).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());

        let found = store.contests_of(&[x, y]).await.unwrap();
        let mut of_x = found[&x].clone();
        of_x.sort_by_key(|id| id.0);
        let mut both = vec![y, z];
        both.sort_by_key(|id| id.0);
        assert_eq!(of_x, both, "a column and a row");
        assert_eq!(found[&y], vec![x], "the contested side too");
        assert!(!found.contains_key(&z), "only the facts asked about");

        assert!(store.resolve(x, y).await.unwrap());
        let after = store.contests_of(&[x, y]).await.unwrap();
        assert_eq!(after[&x], vec![z]);
        assert!(!after.contains_key(&y), "an ended contest is no contest");
    })
    .await;
}

#[tokio::test]
async fn contests_of_follows_a_replaced_fact_to_the_one_that_stands() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, x) = three(&store).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());
        // y is replaced twice, and z once: a column's contest and a row's.
        let mut newest = Vec::new();
        for (old, texts) in [
            (y, vec!["it is signed today", "it is signed at noon"]),
            (z, vec!["it is pending still"]),
        ] {
            let mut last = old;
            for text in texts {
                let newer = written(&store, "alice", text, Trust::Workspace).await;
                assert!(store.supersede(last, newer).await.unwrap());
                last = newer;
            }
            newest.push(last);
        }

        let found = store
            .contests_of(&[x, y, newest[0], newest[1]])
            .await
            .unwrap();
        let mut of_x = found[&x].clone();
        of_x.sort_by_key(|id| id.0);
        newest.sort_by_key(|id| id.0);
        assert_eq!(of_x, newest, "each contest names what stands");
        for standing in newest {
            assert_eq!(found[&standing], vec![x]);
            // A check that finds the pair again finds it in contest already.
            assert!(!store.contest(standing, x).await.unwrap());
            assert!(store.contested_pair(standing, x).await.unwrap());
            assert!(store.contested_pair(x, standing).await.unwrap());
        }
        assert!(!found.contains_key(&y), "a replaced fact is in no contest");
    })
    .await;
}

#[tokio::test]
async fn a_fact_contests_many_and_settling_the_first_promotes_the_next() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, x) = three(&store).await;
        // x, the latest, contests y in its column and z in a row.
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());
        assert!(
            !store.contest(y, x).await.unwrap(),
            "never back, column or row"
        );
        assert!(
            !store.contest(z, x).await.unwrap(),
            "never back, column or row"
        );
        assert!(!store.contest(x, z).await.unwrap(), "once");
        assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(y));
        assert_eq!(store.further_contests().await.unwrap(), vec![(x, z)]);
        let graph = store.graph(&Reading::every()).await.unwrap();
        let contested: Vec<Id> = graph
            .facts
            .iter()
            .filter(|node| node.contested)
            .map(|node| node.id)
            .collect();
        assert!(
            contested.contains(&y) && contested.contains(&z),
            "the graph sees both"
        );

        // x stands over y: the column's contest ends, and z's row takes
        // the column in the same write.
        assert!(store.resolve(x, y).await.unwrap());
        assert_eq!(
            store.fact(x).await.unwrap().unwrap().contests,
            Some(z),
            "promoted"
        );
        assert_eq!(store.further_contests().await.unwrap(), Vec::new());
    })
    .await;
}

#[tokio::test]
async fn every_contest_a_replacement_ended_opens_again_as_trust_falls() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let first = written(&store, "alice", "deploys are on Fridays", Trust::Workspace).await;
        let second = written(&store, "alice", "deploys are at noon", Trust::Workspace).await;
        let rival = written(&store, "alice", "deploys stopped", Trust::Untrusted).await;
        let said = store.fact(rival).await.unwrap().unwrap().derived_from[0];
        assert!(store.contest(rival, first).await.unwrap());
        assert!(store.contest(rival, second).await.unwrap());

        store.set_trust(said, Trust::Workspace).await.unwrap();
        assert!(store.supersede(first, rival).await.unwrap());
        assert!(store.supersede(second, rival).await.unwrap());
        assert_eq!(store.fact(rival).await.unwrap().unwrap().contests, None);
        assert_eq!(store.further_contests().await.unwrap(), Vec::new());

        store.set_trust(said, Trust::Untrusted).await.unwrap();
        for fact in [first, second] {
            assert_eq!(replaced_by(&store, fact).await, None);
            assert!(store.contested_pair(rival, fact).await.unwrap());
        }
        assert!(store.fact(rival).await.unwrap().unwrap().contests.is_some());
        assert_eq!(store.further_contests().await.unwrap().len(), 1);
    })
    .await;
}

/// A fact of one scope by `author`, at `trust`.
pub(super) async fn written(store: &Postgres, author: &str, text: &str, trust: Trust) -> Id {
    let said = Episode::new(text, Id::new())
        .within(Scope::Project("web".to_owned()))
        .trusted(trust)
        .by(author);
    store.record(&said).await.unwrap();
    let fact = Fact::new(text, vec![said.id], 0.8);
    store.assert_fact(&fact, None).await.unwrap();
    fact.id
}

#[tokio::test]
async fn resolving_one_pair_leaves_the_winners_other_contests_and_a_third_partys() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let q = written(&store, "alice", "the review takes a day", Trust::Workspace).await;
        let s_ = written(&store, "alice", "the review takes a week", Trust::Workspace).await;
        let o = written(
            &store,
            "alice",
            "the review takes a month",
            Trust::Workspace,
        )
        .await;
        let w = written(&store, "alice", "the review takes a year", Trust::Workspace).await;
        assert!(store.contest(s_, q).await.unwrap(), "S contests Q");
        assert!(store.contest(o, s_).await.unwrap(), "O contests S");
        assert!(store.contest(w, s_).await.unwrap(), "W contests S");
        // S stands over O: only the pair between them ends.
        assert!(store.resolve(s_, o).await.unwrap());
        assert_eq!(
            store.fact(s_).await.unwrap().unwrap().contests,
            Some(q),
            "S still contests Q"
        );
        assert_eq!(
            store.fact(w).await.unwrap().unwrap().contests,
            Some(s_),
            "W still contests S"
        );
        let lost = store.fact(o).await.unwrap().unwrap();
        assert_eq!((lost.superseded_by, lost.contests), (Some(s_), None));
    })
    .await;
}

#[tokio::test]
async fn confirming_leaves_a_third_partys_contest_of_a_rival_to_follow_its_chain() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let y = written(&store, "alice", "the build runs nightly", Trust::Workspace).await;
        let x = written(&store, "alice", "the build runs hourly", Trust::Workspace).await;
        let w = written(&store, "alice", "the build runs weekly", Trust::Workspace).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(w, y).await.unwrap());
        store.confirm(x, "person:alice").await.unwrap();
        assert_eq!(store.fact(y).await.unwrap().unwrap().superseded_by, Some(x));
        assert_eq!(
            store.fact(w).await.unwrap().unwrap().contests,
            Some(y),
            "W's contest stays, and follows y's chain to x"
        );
    })
    .await;
}

#[tokio::test]
async fn the_contested_read_follows_a_replaced_facts_chain_to_what_stands() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let y = written(&store, "alice", "the build runs nightly", Trust::Workspace).await;
        let x = written(&store, "alice", "the build runs hourly", Trust::Workspace).await;
        let w = written(&store, "alice", "the build runs weekly", Trust::Workspace).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(w, y).await.unwrap());
        store.confirm(x, "person:alice").await.unwrap();
        assert_eq!(store.fact(y).await.unwrap().unwrap().superseded_by, Some(x));
        // The read `GET facts?contested=true` serves.
        let (read, _) = store.facts_in_contest_owned().await.unwrap();
        let ids: Vec<Id> = read.iter().map(|fact| fact.id).collect();
        assert!(ids.contains(&x), "the current version is read: {ids:?}");
        assert!(!ids.contains(&y), "the replaced one is not");
        let weekly = read.iter().find(|fact| fact.id == w).unwrap();
        assert_eq!(weekly.contests, Some(x), "W is paired with what stands");
        assert_eq!(
            store.fact(w).await.unwrap().unwrap().contests,
            Some(y),
            "and the store keeps the contest as made"
        );
        // Contesting the current version again is the same contest.
        assert!(
            !store.contest(w, x).await.unwrap(),
            "compared by chain heads"
        );
    })
    .await;
}

#[tokio::test]
async fn a_held_challengers_rows_mark_nothing() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let t = written(
            &store,
            "alice",
            "the office opens at nine",
            Trust::Workspace,
        )
        .await;
        let u = written(
            &store,
            "alice",
            "the office opens on mondays",
            Trust::Workspace,
        )
        .await;
        let h = written(&store, "alice", "the office never opens", Trust::Untrusted).await;
        assert!(store.contest(h, t).await.unwrap());
        assert!(store.contest(h, u).await.unwrap());
        assert_eq!(
            store.further_contests().await.unwrap().len(),
            1,
            "one in a row"
        );
        let graph = store.graph(&Reading::every().quarantine()).await.unwrap();
        let node = |id: Id| {
            graph
                .facts
                .iter()
                .find(|node| node.id == id)
                .cloned()
                .unwrap()
        };
        assert!(node(h).held, "the challenger is held");
        assert!(
            !node(t).contested && !node(u).contested,
            "a held fact casts no doubt, column or row"
        );
        assert!(
            graph
                .edges
                .iter()
                .all(|edge| !(edge.from == h && edge.kind == crate::graph::Kind::Contests)),
            "nor draws a contest"
        );
    })
    .await;
}

#[tokio::test]
async fn confirming_a_fact_ends_every_contest_it_takes_part_in() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, x) = three(&store).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());
        store.confirm(x, "person:alice").await.unwrap();
        let standing = store.fact(x).await.unwrap().unwrap();
        assert_eq!(
            standing.contests, None,
            "the confirmed fact contests nothing after"
        );
        assert_eq!(
            store.further_contests().await.unwrap(),
            Vec::new(),
            "nor in a row"
        );
        for rival in [y, z] {
            assert_eq!(
                store.fact(rival).await.unwrap().unwrap().superseded_by,
                Some(x)
            );
        }
    })
    .await;
}

#[tokio::test]
async fn settling_a_rows_contest_leaves_the_column_and_forgetting_promotes() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, v) = three(&store).await;
        let said = by("alice", "web", "the addendum is lost");
        store.record(&said).await.unwrap();
        let x = Fact::new("the addendum is lost", vec![said.id], 0.8);
        store.assert_fact(&x, None).await.unwrap();
        let x = x.id;
        // x, the latest, contests y in its column, and z and v in rows.
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());
        assert!(store.contest(x, v).await.unwrap());

        // x stands over z, a row's: the column's contest with y stays.
        assert!(store.resolve(x, z).await.unwrap());
        assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(y));
        assert_eq!(store.further_contests().await.unwrap(), vec![(x, v)]);

        // y forgotten: its contest ends, and v's row takes the column.
        assert!(store.delete_fact(y).await.unwrap());
        assert_eq!(
            store.fact(x).await.unwrap().unwrap().contests,
            Some(v),
            "promoted"
        );
        assert_eq!(store.further_contests().await.unwrap(), Vec::new());
    })
    .await;
}

#[tokio::test]
async fn a_resolved_contest_leaves_the_winner_uncontested_either_way_round() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        let original = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
        store.assert_fact(&original, None).await.unwrap();
        let theirs = by("bob", "web", "deploys are on Thursdays");
        store.record(&theirs).await.unwrap();
        let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
        store
            .assert_fact(&challenge, Some(original.id))
            .await
            .unwrap();
        let again = by("alice", "web", "deploys are on Mondays");
        store.record(&again).await.unwrap();
        let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
        store
            .assert_fact(&correction, Some(original.id))
            .await
            .unwrap();

        let other = by("carol", "api", "the API is in Go");
        store.record(&other).await.unwrap();
        let unrelated = Fact::new("the API is in Go", vec![other.id], 0.8);
        store.assert_fact(&unrelated, None).await.unwrap();
        assert!(
            !store.resolve(correction.id, unrelated.id).await.unwrap(),
            "two facts not in contest are not resolved"
        );

        // The challenge contests the original, which the correction
        // superseded: an admin rules for the challenge.
        assert!(store.resolve(challenge.id, correction.id).await.unwrap());
        let won = store.fact(challenge.id).await.unwrap().unwrap();
        assert_eq!(won.contests, None, "the winner contests nothing after");
        assert_eq!(won.superseded_by, None);
        let overruled = store.fact(correction.id).await.unwrap().unwrap();
        assert_eq!(overruled.superseded_by, Some(challenge.id));
        let log = store.changes(0, 100).await.unwrap();
        let last = log.last().unwrap();
        assert_eq!(
            (last.kind.as_str(), last.state.as_str()),
            ("fact.resolved", "current")
        );

        // Any handle on the schema is shared, and keeps the decision.
        let plain = Postgres::opened(
            admin
                .within(&organizations[0].schema, &organizations[0].role)
                .unwrap(),
            false,
        )
        .await
        .unwrap();
        assert!(
            plain.is_shared(),
            "a shared schema opens shared for every handle"
        );
    })
    .await;
}

#[tokio::test]
async fn a_shared_store_refuses_a_person_episode_and_a_contest_across_scopes() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let vouched = by("alice", "web", "I vouch for this").trusted(Trust::Person);
        refused(&store.record(&vouched).await, "no person-trust episode");

        let web = by("alice", "web", "the web app deploys on Fridays");
        let api = by("alice", "api", "the API deploys on Mondays");
        store.record(&web).await.unwrap();
        store.record(&api).await.unwrap();
        let first = Fact::new("the web app deploys on Fridays", vec![web.id], 0.8);
        store.assert_fact(&first, None).await.unwrap();
        let other = Fact::new("the API deploys on Mondays", vec![api.id], 0.8);
        refused(
            &store.assert_fact(&other, Some(first.id)).await,
            "neither replaces nor contests one in another scope",
        );
        store.assert_fact(&other, None).await.unwrap();
        let crossed = store.supersede(first.id, other.id).await.map(drop);
        assert!(
            matches!(&crossed, Err(Error::Conflict(_))),
            "nor through supersede: {crossed:?}"
        );
    })
    .await;
}
