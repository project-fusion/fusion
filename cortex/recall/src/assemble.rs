//! The assembly of one model call: what stays, what is cleared, and what is dropped.

use std::{collections::HashMap, fmt::Write as _};

use fusion_cortex_core::{
    provider::{Block, Message, Role},
    Id,
};
use fusion_cortex_trace::{Dropped, Part, Piece, Placed};

/// The name a context node records for this assembly.
pub const STRATEGY: &str = "recall/1";

/// How a compaction's summary begins, which is how a later assembly finds an
/// old one to replace.
pub const SUMMARY: &str =
    "Part of this session was dropped to fit the context window. The session's trace holds all of it.";

/// One message of a session's history, with what Recall needs to place it.
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    /// The blocks of a results message no compaction may clear, such as a
    /// skill the model read, by their place in the message. A turn whose
    /// results keep a block is never dropped.
    pub kept: Vec<usize>,
    pub message: Message,
    pub part: Part,
    /// Whether no compaction may drop or clear it.
    pub pinned: bool,
    /// Why it is in the context, as the context node records it.
    pub reason: String,
    /// What it is made of, where the loop that built it says: the rules as the
    /// system prompt, the instruction files, the skills, and the servers'
    /// instructions, each with its size estimated by [`text_tokens`].
    pub pieces: Vec<Piece>,
    /// The trace nodes it came from: a turn's output, or each tool call whose
    /// result a results message holds, in order.
    pub sources: Vec<Id>,
}

impl Item {
    /// A part of a context. The rules, the task, and the person's own words
    /// are pinned, and the rest is not.
    #[must_use]
    pub fn new(part: Part, message: Message, reason: impl Into<String>) -> Self {
        Self {
            kept: Vec::new(),
            message,
            part,
            pinned: matches!(
                part,
                Part::Rules | Part::Task | Part::Instruction | Part::Summary
            ),
            reason: reason.into(),
            pieces: Vec::new(),
            sources: Vec::new(),
        }
    }

    /// The item, with what it is made of, so the context node can say.
    #[must_use]
    pub fn with_pieces(mut self, pieces: Vec<Piece>) -> Self {
        self.pieces = pieces;
        self
    }

    /// The item, keeping the results at `blocks` from any compaction.
    #[must_use]
    pub fn keeping(mut self, blocks: Vec<usize>) -> Self {
        self.kept = blocks;
        self
    }

    /// The item, pinned or not.
    #[must_use]
    pub fn pinned(mut self, pinned: bool) -> Self {
        self.pinned = pinned;
        self
    }

    /// The item, naming the trace nodes it came from.
    #[must_use]
    pub fn from(mut self, sources: Vec<Id>) -> Self {
        self.sources = sources;
        self
    }
}

/// How much a context may hold.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Window {
    /// The most tokens a context may hold.
    pub tokens: u32,
    /// The latest turns kept whole however full the window is, each with what
    /// came back from it.
    pub recent: usize,
    /// What Recall's estimate is multiplied by: the provider's count over
    /// Recall's, for the last context sent, so the estimate follows the
    /// model's own tokenizer. One where nothing has been sent.
    pub scale: f32,
}

impl Window {
    /// A window that never compacts, for a model whose size is not known.
    #[must_use]
    pub fn unbounded() -> Self {
        Self {
            tokens: u32::MAX,
            recent: 0,
            scale: 1.0,
        }
    }
}

/// A context, ready to send, and its record.
#[derive(Clone, Debug, PartialEq)]
pub struct Assembled {
    /// What was left out.
    pub dropped: Vec<Dropped>,
    /// Recall's own estimate of the context's size, before the scale, which a
    /// loop compares with the provider's count to set the next scale.
    pub estimated: u32,
    pub messages: Vec<Message>,
    /// Each part placed, and why.
    pub placed: Vec<Placed>,
    /// The context's size in tokens, estimated and scaled.
    pub tokens: u32,
}

/// A block's size, estimated: about four characters to a token.
fn block_tokens(block: &Block) -> u32 {
    let characters = match block {
        Block::Text { text } | Block::Thinking { text, .. } => text.len(),
        Block::ToolUse { input, name, .. } => name.len() + input.to_string().len(),
        Block::ToolResult { content, .. } => {
            return content.iter().map(block_tokens).sum::<u32>() + 4;
        }
        // An image costs about what a megapixel does at most APIs.
        Block::Image { .. } => return 1600,
    };
    u32::try_from(characters.div_ceil(4)).unwrap_or(u32::MAX) + 4
}

/// A text's size, estimated: about four characters to a token, the rule a
/// block is sized by, without the few tokens a message adds to its own.
#[must_use]
pub fn text_tokens(text: &str) -> u32 {
    u32::try_from(text.chars().count().div_ceil(4)).unwrap_or(u32::MAX)
}

/// A message's size, estimated in tokens.
///
/// ```
/// use fusion_cortex_core::provider::{Message, Role};
///
/// let message = Message::text(Role::User, "a".repeat(400));
///
/// assert_eq!(fusion_cortex_recall::estimate(&message), 108);
/// ```
#[must_use]
pub fn estimate(message: &Message) -> u32 {
    message.content.iter().map(block_tokens).sum::<u32>() + 4
}

/// The longest target a call's description shows, in characters.
const TARGET: usize = 120;

/// A tool call in a line: its name, and the path, pattern, command, or URL it
/// was given, where it was given one, cut to 120 characters.
#[must_use]
pub fn describe(name: &str, input: &serde_json::Value) -> String {
    ["path", "pattern", "command", "url"]
        .iter()
        .find_map(|key| input[key].as_str())
        .map_or_else(
            || name.to_owned(),
            |target| {
                let line = target.split_whitespace().collect::<Vec<_>>().join(" ");
                if line.chars().count() > TARGET {
                    let cut: String = line.chars().take(TARGET).collect();
                    format!("{name} {cut}…")
                } else {
                    format!("{name} {line}")
                }
            },
        )
}

/// The room the summary keeps for the calls the dropped turns made, in tokens.
const CALLED: u32 = 150;

/// The dropped turns' calls, as many as fit the room kept for them, and a
/// count of the rest.
pub(super) fn listed(calls: &[String]) -> String {
    let room = usize::try_from(CALLED * 4).unwrap_or(usize::MAX) - 40;
    let mut said = String::new();
    for (index, call) in calls.iter().enumerate() {
        if said.len() + call.len() + 2 > room {
            let _ = write!(said, "; and {} more", calls.len() - index);
            break;
        }
        if index > 0 {
            said.push_str("; ");
        }
        said.push_str(call);
    }
    said
}

pub(super) fn scaled(tokens: u32, scale: f32) -> u32 {
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::cast_precision_loss,
        reason = "an estimate, clamped to the range of a token count"
    )]
    let scaled = (tokens as f32 * scale.max(0.0)).min(u32::MAX as f32) as u32;
    scaled
}

/// One item while it is assembled.
struct Working {
    item: Item,
    kept: bool,
    tokens: u32,
}

/// A context while it is assembled: its items, and what has gone.
struct Assembly {
    /// The budget each stage works to: the window, less the room the summary
    /// keeps once anything must go.
    budget: u32,
    /// A summary an earlier assembly wrote, which this one keeps where it
    /// drops nothing and extends where it does, and its size.
    earlier: Option<(String, u32)>,
    /// The calls the dropped turns made.
    called: Vec<String>,
    dropped: Vec<Dropped>,
    /// Where the latest turns begin, which no stage touches.
    tail: usize,
    window: Window,
    working: Vec<Working>,
}

impl Assembly {
    fn new(items: &[Item], window: Window, state: Option<&str>) -> Self {
        // A summary from an earlier assembly, as its own item or inside the
        // task, is held apart, to be kept or extended.
        let mut earlier = None;
        let mut working: Vec<Working> = Vec::new();
        for item in items {
            let mut item = item.clone();
            item.message.content.retain(|block| match block {
                Block::Text { text } if text.starts_with(SUMMARY) => {
                    earlier = Some(text.clone());
                    false
                }
                _ => true,
            });
            if item.message.content.is_empty() {
                continue;
            }
            working.push(Working {
                tokens: estimate(&item.message),
                item,
                kept: true,
            });
        }
        let earlier = earlier.map(|text| {
            let tokens = block_tokens(&Block::text(text.clone()));
            (text, tokens)
        });
        let turns: Vec<usize> = working
            .iter()
            .enumerate()
            .filter(|(_, one)| one.item.part == Part::Turn)
            .map(|(index, _)| index)
            .collect();
        let tail = if window.recent == 0 {
            working.len()
        } else {
            turns
                .len()
                .checked_sub(window.recent)
                .map_or(0, |first| turns[first])
        };
        let mut assembly = Self {
            budget: window.tokens,
            earlier,
            called: Vec::new(),
            dropped: Vec::new(),
            tail,
            window,
            working,
        };
        if assembly.total() > window.tokens {
            let state = state.map_or(0, |state| block_tokens(&Block::text(state)));
            assembly.budget = window.tokens.saturating_sub(scaled(
                block_tokens(&Block::text(SUMMARY)) + state + CALLED,
                window.scale,
            ));
        }
        assembly
    }

    /// The kept items' size, scaled, with an earlier summary while nothing
    /// has been dropped to replace it.
    fn total(&self) -> u32 {
        let earlier = match &self.earlier {
            Some((_, tokens)) if self.dropped.is_empty() => *tokens,
            _ => 0,
        };
        scaled(
            self.working
                .iter()
                .filter(|one| one.kept)
                .map(|one| one.tokens)
                .sum::<u32>()
                + earlier,
            self.window.scale,
        )
    }

    fn over(&self) -> bool {
        self.total() > self.budget
    }

    /// Clears the oldest tool results to a line each, until the context fits.
    fn clear(&mut self) {
        for index in 0..self.tail {
            if !self.over() {
                return;
            }
            if self.working[index].item.pinned || self.working[index].item.part != Part::Results {
                continue;
            }
            let calls = self.calls_before(index);
            let one = &mut self.working[index];
            let sources = one.item.sources.clone();
            let kept = one.item.kept.clone();
            for (position, block) in one.item.message.content.iter_mut().enumerate() {
                if kept.contains(&position) {
                    continue;
                }
                let Block::ToolResult {
                    content,
                    tool_use_id,
                    ..
                } = block
                else {
                    continue;
                };
                let summary = calls
                    .get(tool_use_id)
                    .cloned()
                    .unwrap_or_else(|| "a tool call".to_owned());
                let before = content.iter().map(block_tokens).sum::<u32>();
                let stub = vec![Block::text(format!(
                    "[Cleared to fit the context window: {summary}. Call it again to see its result.]"
                ))];
                let after = stub.iter().map(block_tokens).sum::<u32>();
                if after >= before {
                    continue;
                }
                *content = stub;
                self.dropped.push(Dropped {
                    cleared: true,
                    part: Part::Results,
                    source: sources.get(position).copied(),
                    summary,
                    tokens: scaled(before - after, self.window.scale),
                });
            }
            one.tokens = estimate(&one.item.message);
        }
    }

    /// The calls the turn before `index` made, each by its id, in a line.
    /// Ids are looked up in that turn alone: some clients give every turn's
    /// first call the same id.
    fn calls_before(&self, index: usize) -> HashMap<String, String> {
        self.working[..index]
            .iter()
            .rev()
            .find(|one| one.item.part == Part::Turn)
            .map(|turn| {
                turn.item
                    .message
                    .content
                    .iter()
                    .filter_map(|block| match block {
                        Block::ToolUse { id, input, name } => {
                            Some((id.clone(), describe(name, input)))
                        }
                        _ => None,
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// How many items the turn at `index` goes with: itself, and what came
    /// back from it. None where it must stay.
    fn unit(&self, index: usize) -> Option<usize> {
        let one = &self.working[index];
        if !one.kept || one.item.part != Part::Turn || one.item.pinned {
            return None;
        }
        let follows = self
            .working
            .get(index + 1)
            .filter(|next| next.item.message.role == Role::User && next.item.part != Part::Turn);
        match follows {
            // A turn whose results are pinned, or keep a block, stays with
            // them.
            Some(next) if next.item.pinned || !next.item.kept.is_empty() => None,
            Some(_) if index + 1 >= self.tail => None,
            Some(_) => Some(2),
            None => Some(1),
        }
    }

    /// Drops the oldest whole turns, each with what came back from it, until
    /// the context fits.
    fn drop_turns(&mut self) {
        let mut index = 0;
        while index < self.tail && self.over() {
            let Some(size) = self.unit(index) else {
                index += 1;
                continue;
            };
            let called: Vec<String> = self.working[index]
                .item
                .message
                .content
                .iter()
                .filter_map(|block| match block {
                    Block::ToolUse { input, name, .. } => Some(describe(name, input)),
                    _ => None,
                })
                .collect();
            let summary = if called.is_empty() {
                "a turn that called no tool".to_owned()
            } else {
                format!("a turn that called {}", called.join(", "))
            };
            self.called.extend(called);
            let freed: u32 = self.working[index..index + size]
                .iter()
                .map(|one| one.tokens)
                .sum();
            for one in &mut self.working[index..index + size] {
                one.kept = false;
            }
            self.dropped.push(Dropped {
                cleared: false,
                part: Part::Turn,
                source: self.working[index].item.sources.first().copied(),
                summary,
                tokens: scaled(freed, self.window.scale),
            });
            index += size;
        }
    }

    /// Drops the facts from memory, until the context fits.
    fn drop_facts(&mut self) {
        for position in 0..self.working.len() {
            if !self.over() {
                return;
            }
            let one = &mut self.working[position];
            if one.item.part == Part::Facts && !one.item.pinned && one.kept {
                one.kept = false;
                self.dropped.push(Dropped {
                    cleared: false,
                    part: Part::Facts,
                    source: one.item.sources.first().copied(),
                    summary: "the facts from memory".to_owned(),
                    tokens: scaled(one.tokens, self.window.scale),
                });
            }
        }
    }

    /// The summary of what went: an earlier one kept where nothing more
    /// went, and otherwise a new one that carries the calls the earlier one
    /// named, and its account of the task where `state` gives none.
    fn summary(&self, state: Option<&str>) -> Option<String> {
        const CALLED_BEFORE: &str = "The dropped turns called: ";
        let earlier = self.earlier.as_ref().map(|(text, _)| text.as_str());
        if self.dropped.is_empty() {
            return earlier.map(str::to_owned);
        }
        let mut called = Vec::new();
        let mut account = None;
        for paragraph in earlier
            .map(|text| text.split("\n\n").skip(1))
            .into_iter()
            .flatten()
        {
            match paragraph.strip_prefix(CALLED_BEFORE) {
                Some(list) => called.push(list.trim_end_matches('.').to_owned()),
                None if account.is_none() => account = Some(paragraph.to_owned()),
                None => {}
            }
        }
        called.extend(self.called.iter().cloned());
        let mut text = SUMMARY.to_owned();
        if !called.is_empty() {
            let _ = write!(text, "\n\n{CALLED_BEFORE}{}.", listed(&called));
        }
        let state = state
            .map(str::trim)
            .filter(|state| !state.is_empty())
            .map(str::to_owned)
            .or(account);
        if let Some(state) = state {
            text.push_str("\n\n");
            text.push_str(&state);
        }
        Some(text)
    }

    /// The messages to send, merging two in a row from the person, and the
    /// summary joined to the task, where the model reads what it is doing.
    fn finish(self, summary: Option<&str>) -> Assembled {
        let scale = self.window.scale;
        let mut messages: Vec<Message> = Vec::new();
        let mut placed = Vec::new();
        let mut estimated = 0;
        // The summary joins the task, or the first message from the person
        // where no part is the task.
        let host = self
            .working
            .iter()
            .position(|one| one.kept && one.item.part == Part::Task)
            .or_else(|| {
                self.working
                    .iter()
                    .position(|one| one.kept && one.item.message.role == Role::User)
            });
        for (index, one) in self.working.iter().enumerate().filter(|(_, one)| one.kept) {
            let merges = messages.last().is_some_and(|last| {
                last.role == one.item.message.role
                    && last.role != Role::System
                    && !one
                        .item
                        .message
                        .content
                        .iter()
                        .any(|block| matches!(block, Block::ToolResult { .. }))
            });
            match messages.last_mut() {
                Some(last) if merges => last
                    .content
                    .extend(one.item.message.content.iter().cloned()),
                _ => messages.push(one.item.message.clone()),
            }
            let at = messages.len() - 1;
            placed.push(Placed {
                pieces: one
                    .item
                    .pieces
                    .iter()
                    .map(|piece| Piece {
                        tokens: scaled(piece.tokens, scale),
                        ..piece.clone()
                    })
                    .collect(),
                blocks: one.item.message.content.len(),
                message: at,
                part: one.item.part,
                pinned: one.item.pinned,
                reason: one.item.reason.clone(),
                sources: one.item.sources.clone(),
                tokens: scaled(one.tokens, scale),
            });
            estimated += one.tokens;
            if let (true, Some(text)) = (host == Some(index), summary) {
                let block = Block::text(text);
                let tokens = block_tokens(&block);
                messages[at].content.push(block);
                placed.push(Placed {
                    pieces: Vec::new(),
                    blocks: 1,
                    message: at,
                    sources: Vec::new(),
                    part: Part::Summary,
                    pinned: true,
                    reason: "what the dropped turns did, and where the task stands".to_owned(),
                    tokens: scaled(tokens, scale),
                });
                estimated += tokens;
            }
        }
        Assembled {
            dropped: self.dropped,
            estimated,
            messages,
            placed,
            tokens: scaled(estimated, scale),
        }
    }
}

/// Builds a context from `items` that fits `window`, and records what it
/// placed and what it left out.
///
/// `state` is the loop's own account of where the task stands, such as its
/// plan, which the summary carries when anything was dropped.
///
/// ```
/// use fusion_cortex_core::provider::{Message, Role};
/// use fusion_cortex_recall::{assemble, Item, Part, Window};
///
/// let mut items = vec![
///     Item::new(Part::Rules, Message::text(Role::System, "Never edit generated files."), "the rules"),
///     Item::new(Part::Task, Message::text(Role::User, "fix the build"), "the task"),
/// ];
/// for turn in 0..20 {
///     items.push(Item::new(Part::Turn, Message::text(Role::Assistant, "x".repeat(400)), "a turn"));
///     items.push(Item::new(Part::Feedback, Message::text(Role::User, "the build still fails"), "a check"));
/// }
/// let window = Window { tokens: 1_000, recent: 2, scale: 1.0 };
///
/// let context = assemble(&items, window, Some("Plan: 1 of 3 steps done."));
///
/// assert!(context.tokens <= 1_000);
/// assert_eq!(context.messages[0].joined(), "Never edit generated files.");
/// assert!(context.messages[1].joined().contains("Plan: 1 of 3 steps done."));
/// assert!(!context.dropped.is_empty());
/// ```
#[must_use]
pub fn assemble(items: &[Item], window: Window, state: Option<&str>) -> Assembled {
    let mut assembly = Assembly::new(items, window, state);
    assembly.clear();
    assembly.drop_turns();
    assembly.drop_facts();
    let summary = assembly.summary(state);
    assembly.finish(summary.as_deref())
}
