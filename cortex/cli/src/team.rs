//! Sharing with a team: signing in, signing out, and what is shared.

use fusion_cortex_engram::shared::Purpose;
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
};

use super::{
    args::{Sources, Verb},
    data, emit, login,
    notes::notes,
    place, reach, render, settings, sharing, source, terminal, warn,
};
use crate::{ceiling::Ceiling, settings::Settings};

/// The commands that write to or list the organization's shared memory.
pub(super) async fn share(verb: Verb, settings: &Settings, json: bool) -> Outcome<Code> {
    match verb {
        Verb::Share { text } => {
            let purpose = Ceiling::session()?.sharing();
            let scope = sharing::scope(&settings.scope, settings.scope_named)?;
            let (shared, place) = reach(settings).await?;
            let report =
                sharing::ask(&shared, place, purpose, &[text], &scope, "cortex share").await?;
            emit(&report, json, sharing::requested);
            Ok(if report.stopped.is_some() {
                Code::Input
            } else {
                Code::Ok
            })
        }
        Verb::Ingest {
            files,
            whole,
            source,
            shared: true,
            ..
        } => {
            let notes = notes(&files, whole, source.as_deref())?;
            if notes.is_empty() {
                return Err(Failure::input(
                    "nothing to record",
                    "the text holds no paragraph",
                ));
            }
            // What the text came from, for the approval page: the files, not
            // their paragraphs.
            let mut from: Vec<&str> = notes.iter().map(|note| note.author.as_str()).collect();
            from.dedup();
            // By name: a full path says who the person is, and can name a client.
            let from: Vec<String> = from.into_iter().map(source::name_of).collect();
            let via = format!("cortex ingest {}", from.join(", "));
            let texts: Vec<String> = notes.iter().map(|note| note.text.clone()).collect();
            let scope = sharing::scope(&settings.scope, settings.scope_named)?;
            let (shared, place) = reach(settings).await?;
            let report =
                sharing::ask(&shared, place, Purpose::Ingest, &texts, &scope, &via).await?;
            emit(&report, json, sharing::requested);
            Ok(if report.stopped.is_some() {
                Code::Input
            } else {
                Code::Ok
            })
        }
        Verb::Requests => {
            let (shared, place) = reach(settings).await?;
            emit(&sharing::list(&shared, place).await?, json, sharing::listed);
            Ok(Code::Ok)
        }
        Verb::Sources(Sources::Ask {
            name,
            projects,
            kinds,
        }) => {
            let place = place(settings)?;
            let asked = login::ask_source(place, &data()?, &name, &projects, &kinds).await?;
            emit(&asked, json, |asked| sharing::asked(asked, &name));
            Ok(Code::Ok)
        }
        Verb::Withdraw { request } => {
            let (shared, _) = reach(settings).await?;
            let withdrawn = sharing::withdraw(&shared, &request).await?;
            emit(&withdrawn, json, |withdrawn| {
                format!("Withdrew request {}.", withdrawn.id)
            });
            Ok(Code::Ok)
        }
        _ => unreachable!("only the shared commands come here"),
    }
}

/// Runs `cortex login`: signs in to the organization the config file names,
/// or, where it names none or a flag names another, chooses one and writes it
/// there.
pub(super) async fn sign_in(
    settings: &Settings,
    config: Option<&std::path::Path>,
    organization: Option<&str>,
    service: Option<&str>,
    json: bool,
) -> Outcome<Code> {
    let show = |address: &str| {
        eprintln!("Sign in in your browser. If it does not open, visit:\n{address}\n");
        login::open_browser(address);
    };
    let signed = match &settings.shared {
        Some(place) if organization.is_none() && service.is_none() => {
            login::agreed(place, &data()?, terminal::confirm).await?;
            login::login(place, &data()?, show).await?
        }
        kept => {
            let service = service
                .or(kept.as_ref().map(|place| place.service.as_str()))
                .unwrap_or(login::SERVICE);
            eprintln!("Signing in at {}.", login::written(service));
            login::known(service, None, terminal::confirm)?;
            let (place, mut signed) =
                login::set_up(service, organization, &data()?, show, choose).await?;
            signed.config = Some(settings::keep_shared(config, &place)?);
            signed
        }
    };
    emit(&signed, json, signed_in);
    Ok(Code::Ok)
}

/// How `login` prints: where the person is signed in, by the organization's id
/// only where its name is not known, and one thing to do next. The name is its
/// owner's, and the service gives it.
pub(super) fn signed_in(signed: &login::Signed) -> String {
    let who = signed.name.as_ref().map_or_else(
        || format!("organization {}", signed.organization),
        |name| render::line(name),
    );
    let mut line = format!("Signed in to {who} at {}.", login::written(&signed.service));
    if let Some(config) = &signed.config {
        line.push_str("\nSaved the organization in ");
        line.push_str(&config.display().to_string());
        line.push('.');
    }
    line.push_str("\n\nNext, ask it a question:\n  cortex recall \"When do we deploy?\"");
    line
}

/// Which of the person's organizations to sign in to, asked on the terminal.
fn choose(listed: &[fusion_cortex_engram::shared::Membership]) -> Outcome<usize> {
    let options: Vec<String> = listed.iter().map(login::described).collect();
    match terminal::choose("Which organization?", &options) {
        terminal::Choice::Picked(at) => Ok(at),
        terminal::Choice::Declined => {
            Err(Failure::input("not signed in", "no organization was chosen").hint("cortex login"))
        }
        terminal::Choice::NoTerminal => Err(Failure::input(
            "you belong to more than one organization with Cortex for Teams",
            "there is no terminal to ask which one on",
        )
        .hint("cortex login --organization <name>")
        .choices(options)),
    }
}

pub(super) async fn sign_out(settings: &Settings, json: bool) -> Outcome<Code> {
    let data = data()?;
    let forgotten = login::forget(&data).await?;
    // A computer signed out of the organization keeps none of the words its
    // sign-ins copied, in every store they copied into; a store it cannot
    // reach stays owed, and the next sign-out tries it again. That runs while
    // the platform ends the session, which may take some seconds.
    let waits = || {
        if !json {
            eprintln!("Ending the session. This takes about 10 seconds.");
        }
    };
    let (mut left, cleaned) = tokio::join!(
        forgotten.end(waits),
        sharing::clean_owed(&data, &settings.store, &sharing::Opened)
    );
    left.copies_forgotten = cleaned.forgotten;
    left.owed = cleaned
        .owed
        .iter()
        .map(|store| sharing::named(store))
        .collect();
    if !left.owed.is_empty() {
        warn(
            &[format!(
                "The copies of team facts in {} could not be deleted: run cortex logout again to try once more.",
                left.owed.join(", ")
            )],
            json,
        );
    }
    emit(&left, json, |left| {
        let line = match (left.forgotten, left.ended, left.spent) {
            (false, ..) => "There was no sign-in to forget.",
            (true, true, _) => "Signed out here and at the platform.",
            (true, false, true) => {
                "Signed out here. The platform no longer renews this sign-in, so any copy of it stops working within about an hour."
            }
            (true, false, false) => {
                "Signed out here. The platform did not end the session, so a copy of this sign-in may still work."
            }
        };
        if left.copies_forgotten > 0 {
            format!(
                "{line}\nDeleted {} trace records holding team facts.",
                left.copies_forgotten
            )
        } else {
            line.to_owned()
        }
    });
    Ok(Code::Ok)
}
