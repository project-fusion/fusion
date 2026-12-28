//! The facts that hold a question's words.

use fusion_cortex_core::Id;

use super::{by, shared, three, with_organizations};
use crate::{
    store::{
        postgres::{words::MATCHED, Postgres},
        Store,
    },
    Fact, Scope,
};

#[tokio::test]
async fn by_words_reads_current_facts_in_the_scopes_named_and_no_operator() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (signed, pending, void) = three(&store).await;
        let elsewhere = by("carol", "api", "the addendum is signed in the api project");
        store.record(&elsewhere).await.unwrap();
        let other = Fact::new(
            "the addendum is signed in the api project",
            vec![elsewhere.id],
            0.8,
        );
        store.assert_fact(&other, None).await.unwrap();
        let web = [Scope::Project("web".to_owned())];
        let words = |list: &[&str]| {
            list.iter()
                .map(|word| (*word).to_owned())
                .collect::<Vec<_>>()
        };

        let found: Vec<Id> = store
            .by_words(&words(&["SIGNED", "void"]), &web, 10)
            .await
            .unwrap()
            .iter()
            .map(|fact| fact.id)
            .collect();
        assert_eq!(found.len(), 2, "both words, any case, one scope");
        assert!(found.contains(&signed) && found.contains(&void));
        assert!(!found.contains(&pending) && !found.contains(&other.id));
        assert_eq!(
            store
                .by_words(&words(&["addendum"]), &web, 1)
                .await
                .unwrap()
                .len(),
            1,
            "at most"
        );
        assert!(
            store
                .by_words(&words(&["sign"]), &web, 10)
                .await
                .unwrap()
                .is_empty(),
            "a word is matched whole"
        );
        let stemmed: Vec<Id> = store
            .by_stems(&words(&["sign"]), &web, 10)
            .await
            .unwrap()
            .iter()
            .map(|fact| fact.id)
            .collect();
        assert_eq!(stemmed, vec![signed], "a stem finds the words it starts");
        assert!(
            store
                .by_words(&words(&["signed') | ('void", "!signed", "a&b"]), &web, 10)
                .await
                .unwrap()
                .is_empty(),
            "a word that is not letters and digits is left out"
        );

        let newer = by("alice", "web", "the addendum is void, not signed");
        store.record(&newer).await.unwrap();
        let replacing = Fact::new("the addendum is void, not signed", vec![newer.id], 0.8);
        store.assert_fact(&replacing, Some(void)).await.unwrap();
        let current: Vec<Id> = store
            .by_words(&words(&["void"]), &web, 10)
            .await
            .unwrap()
            .iter()
            .map(|fact| fact.id)
            .collect();
        assert_eq!(
            current,
            vec![replacing.id],
            "a replaced fact is not current"
        );
    })
    .await;
}

#[tokio::test]
async fn an_old_fact_is_found_by_its_rare_word_past_the_most_a_common_word_gives() {
    with_organizations(1, |admin, organizations| async move {
        let store = Postgres::opened(organizations[0].store_on(&admin), false)
            .await
            .unwrap();
        let said = by("alice", "web", "the release waits for kestrel");
        store.record(&said).await.unwrap();
        let old = Fact::new("the release waits for kestrel", vec![said.id], 0.8);
        store.assert_fact(&old, None).await.unwrap();
        // More facts than the search ranks, all newer, that hold the
        // common word, and one word that reaches the limit too.
        let mut transaction = store.database.begin().await.unwrap();
        sqlx::query(
            "INSERT INTO facts (id, content, confidence, updated_at, scope, scope_name, trust)
                 SELECT gen_random_uuid(), 'release ' || n || ' went out' ||
                     CASE WHEN n <= $1 THEN ' to Dublin' ELSE '' END,
                     0.8, now(), 'project', 'web', 'person'
                 FROM generate_series(1, $1 + 500) AS n ORDER BY n",
        )
        .bind(MATCHED)
        .execute(&mut *transaction)
        .await
        .unwrap();
        transaction.commit().await.unwrap();
        let web = [Scope::Project("web".to_owned())];
        let stems = |list: &[&str]| {
            list.iter()
                .map(|word| (*word).to_owned())
                .collect::<Vec<_>>()
        };

        let found = store
            .by_stems(&stems(&["releas", "dublin", "kestrel"]), &web, 1_500)
            .await
            .unwrap();
        assert!(
            found.iter().any(|fact| fact.id == old.id),
            "the rare word's fact, though the common words fill the search"
        );
        assert_eq!(found.len(), 1_000, "no more than the search ranks");
        assert_eq!(
            found
                .iter()
                .filter(|fact| fact.content.contains("Dublin"))
                .count(),
            999,
            "then the word whose facts reach further back"
        );
    })
    .await;
}
