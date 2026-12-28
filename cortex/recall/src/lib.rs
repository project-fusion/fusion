//! Context assembly: what a model call is shown.
//!
//! **A context is assembled, never accumulated.** A loop keeps its whole
//! history as [`Item`]s, and [`assemble`] builds each call's context from them
//! to fit the model's window. Trace records what was placed and why, and what
//! was dropped, on the context node, so a reader can tell what the model saw
//! and a replay sends it the same.
//!
//! **Pinned parts are never dropped.** The rules, the task, and what the
//! person said after it stay whole however full the window is, because those
//! are what a harness that summarizes its history loses first.
//!
//! **Compaction clears before it drops, and records both.** Over the window,
//! the oldest tool results are cleared to a line that names the call, then the
//! oldest whole turns go, then the facts from memory. The latest turns stay
//! whole. Each step is a [`Dropped`], and the context gains one summary that
//! names what the dropped turns did, beside the loop's own account of where
//! the task stands.
//!
//! **Retrieval is a strategy.** A [`Scorer`] ranks Engram's facts against a
//! query. [`Overlap`] counts shared words, [`Vector`] compares the question's
//! embedding with each fact's, and [`Weighted`] combines scorers, so a
//! paraphrase and an exact term both count. Each reports a pinned id, and
//! [`Scorer::explain`] records why a fact was placed.
//!
//! **A caller names the scopes it may read.** [`relevant`] places no fact
//! whose scope is outside them, however well it scores.
//!
//! **A selection holds facts below the trust it places.** [`Selection`]
//! places every trust level by default, and [`label::fact`] puts each
//! untrusted fact between `<untrusted>` tags naming its source. Quarantine
//! raises the least trust placed to `Tool`, and is on from the first write
//! in team and organization scopes, where the reader did not choose the
//! source.

mod assemble;
mod score;
mod select;

pub use assemble::{
    assemble, describe, estimate, text_tokens, Assembled, Item, Window, STRATEGY, SUMMARY,
};
pub use score::{
    sought_stems, stem, stems, words, Overlap, Scorer, Stemmed, Vector, Weighted, COUNTED,
};
pub use select::{alongside, relevant, shared, similarity, Found, Origin, Selection};

pub use fusion_cortex_trace::{Dropped, Part, Piece, Placed};

pub mod label;

#[cfg(test)]
mod tests;
