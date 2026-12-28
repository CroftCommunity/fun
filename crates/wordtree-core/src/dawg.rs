//! The dictionary as a minimal DAWG (directed acyclic word graph).
//!
//! A DAWG is a letter trie with identical sub-trees merged, so a word list
//! whose words share endings ("-ing", "-s") is stored once per ending rather
//! than once per word. The encoding follows Appel and Jacobson, "The World's
//! Fastest Scrabble Program" (CACM 31(5), 1988): the graph is a flat array of
//! 32-bit edges, a node is a contiguous run of edges sorted by letter, and each
//! edge points at the run of the node it leads to.
//!
//! ```text
//! word 0        header: the magic "WTD1"
//! word 1..      edges. bits 0..=4 letter (0 = a .. 25 = z)
//!                      bit 5      TERMINAL: the letters so far, plus this one, are a word
//!                      bit 6      LAST: this edge closes its node's run
//!                      bits 7..   child: index of the child's first edge, 0 = no children
//! ```
//!
//! The root node's run starts at word 1. Words are little-endian, so the bytes
//! are the same on every target. Lookups never index out of range, so even
//! malformed bytes cannot panic; [`Dawg::from_bytes`] is where they are refused.
//!
//! Built by incremental minimisation over a sorted list (each finished branch is
//! merged with an identical one already registered), so the result is the
//! minimal graph for the list, and the same list always gives the same bytes.

use std::collections::{HashMap, VecDeque};

use crate::MAX_WORD_LEN;

/// The header word, `"WTD1"` read little-endian.
pub const MAGIC: u32 = u32::from_le_bytes(*b"WTD1");
/// Edge flag: the path ending in this edge spells a word.
pub const TERMINAL: u32 = 1 << 5;
/// Edge flag: this edge is the last of its node's run.
pub const LAST: u32 = 1 << 6;
const LETTER_MASK: u32 = 0x1f;
const CHILD_SHIFT: u32 = 7;
const MAX_CHILD: u32 = (1 << (32 - CHILD_SHIFT)) - 1;
const LETTERS: u8 = 26;

static EMBEDDED: &[u8] = include_bytes!("../data/lexicon.dawg");

/// A word list [`build`] cannot represent. `line` counts from 1.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum BuildError {
    /// A word is not strictly after the one before it.
    #[error("line {line}: not strictly after the previous word")]
    NotSorted {
        /// The offending line.
        line: usize,
    },
    /// An empty word.
    #[error("line {line}: empty word")]
    Empty {
        /// The offending line.
        line: usize,
    },
    /// A word holds something other than `a-z`.
    #[error("line {line}: not lowercase a-z")]
    NotLowercase {
        /// The offending line.
        line: usize,
    },
    /// A word is longer than the board.
    #[error("line {line}: longer than {MAX_WORD_LEN} letters")]
    TooLong {
        /// The offending line.
        line: usize,
    },
    /// The graph has more edges than an edge's child field can address.
    #[error("too many edges for the encoding")]
    TooLarge,
}

/// Bytes [`Dawg::from_bytes`] refuses. `edge` is a word index into the array.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum DawgError {
    /// Shorter than the header.
    #[error("shorter than the header")]
    TooShort,
    /// Not a whole number of 32-bit words.
    #[error("not a whole number of 32-bit words")]
    Ragged,
    /// The header is not [`MAGIC`].
    #[error("bad magic")]
    BadMagic,
    /// An edge's letter is not `0..26`.
    #[error("edge {edge}: letter out of range")]
    BadLetter {
        /// The offending edge.
        edge: usize,
    },
    /// An edge's child is past the end, or is the header.
    #[error("edge {edge}: child out of range")]
    BadChild {
        /// The offending edge.
        edge: usize,
    },
    /// The final edge does not close its run, so a walk could run off the end.
    #[error("the final edge does not close its node")]
    Unterminated,
}

/// A position in the graph: the letters walked so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Node {
    first: u32,
    terminal: bool,
}

impl Node {
    /// A node with no children that is not a word: where a failed walk ends.
    pub const NONE: Node = Node {
        first: 0,
        terminal: false,
    };

    /// Whether the letters walked to reach this node spell a word.
    #[must_use]
    pub fn is_terminal(self) -> bool {
        self.terminal
    }
}

/// A read-only view of DAWG bytes.
#[derive(Debug, Clone, Copy)]
pub struct Dawg<'a> {
    bytes: &'a [u8],
}

impl Dawg<'static> {
    /// The shipped dictionary (`data/lexicon.dawg`, built from
    /// `data/lexicon.txt`). Its well-formedness is checked by the crate's
    /// tests rather than on every load.
    #[must_use]
    pub fn embedded() -> Self {
        Dawg { bytes: EMBEDDED }
    }

    /// The shipped dictionary's raw bytes.
    #[must_use]
    pub fn embedded_bytes() -> &'static [u8] {
        EMBEDDED
    }
}

impl<'a> Dawg<'a> {
    /// Check `bytes` and view them as a DAWG.
    ///
    /// # Errors
    ///
    /// A [`DawgError`] naming the first problem found: the length, the header,
    /// an edge's letter or child, or a final run that never closes.
    pub fn from_bytes(bytes: &'a [u8]) -> Result<Self, DawgError> {
        if bytes.len() < 4 {
            return Err(DawgError::TooShort);
        }
        if !bytes.len().is_multiple_of(4) {
            return Err(DawgError::Ragged);
        }
        let d = Dawg { bytes };
        if d.word(0) != Some(MAGIC) {
            return Err(DawgError::BadMagic);
        }
        let count = d.len();
        for i in 1..count {
            let e = d.word(i).unwrap_or(0);
            if e & LETTER_MASK >= u32::from(LETTERS) {
                return Err(DawgError::BadLetter { edge: i });
            }
            let child = (e >> CHILD_SHIFT) as usize;
            if child >= count {
                return Err(DawgError::BadChild { edge: i });
            }
        }
        if count > 1 && d.word(count - 1).unwrap_or(0) & LAST == 0 {
            return Err(DawgError::Unterminated);
        }
        Ok(d)
    }

    /// The node before any letter.
    #[must_use]
    pub fn root(&self) -> Node {
        if self.len() > 1 {
            Node {
                first: 1,
                terminal: false,
            }
        } else {
            Node::NONE
        }
    }

    /// The node reached from `node` by `letter` (`0..26`), if any word continues that way.
    #[must_use]
    pub fn child(&self, node: Node, letter: u8) -> Option<Node> {
        if letter >= LETTERS {
            return None;
        }
        self.edges(node)
            .find(|&e| e & LETTER_MASK == u32::from(letter))
            .map(|e| Node {
                first: e >> CHILD_SHIFT,
                terminal: e & TERMINAL != 0,
            })
    }

    /// The letters that continue some word from `node`, ascending.
    #[must_use]
    pub fn letters(&self, node: Node) -> Vec<u8> {
        self.edges(node).map(|e| (e & LETTER_MASK) as u8).collect()
    }

    /// Whether `word`, as letter indices `0..26`, is in the dictionary.
    #[must_use]
    pub fn contains(&self, word: &[u8]) -> bool {
        if word.is_empty() {
            return false;
        }
        let mut node = self.root();
        for &letter in word {
            match self.child(node, letter) {
                Some(next) => node = next,
                None => return false,
            }
        }
        node.terminal
    }

    /// Whether `word`, lowercase `a-z`, is in the dictionary. Anything else is not.
    #[must_use]
    pub fn contains_str(&self, word: &str) -> bool {
        let mut letters = Vec::with_capacity(word.len());
        for b in word.bytes() {
            if !b.is_ascii_lowercase() {
                return false;
            }
            letters.push(b - b'a');
        }
        self.contains(&letters)
    }

    /// Every word, in ascending order. Walks at most [`MAX_WORD_LEN`] deep, so
    /// even a graph with a cycle in it cannot make this loop forever.
    #[must_use]
    pub fn words(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut prefix = Vec::with_capacity(MAX_WORD_LEN);
        self.collect(self.root(), &mut prefix, &mut out);
        out
    }

    fn collect(&self, node: Node, prefix: &mut Vec<u8>, out: &mut Vec<String>) {
        if prefix.len() >= MAX_WORD_LEN {
            return;
        }
        for e in self.edges(node) {
            prefix.push(b'a' + (e & LETTER_MASK) as u8);
            if e & TERMINAL != 0 {
                out.push(String::from_utf8_lossy(prefix).into_owned());
            }
            let child = Node {
                first: e >> CHILD_SHIFT,
                terminal: e & TERMINAL != 0,
            };
            self.collect(child, prefix, out);
            prefix.pop();
        }
    }

    /// The edges of `node`'s run, in order. Empty for a node with no children
    /// or a run that starts out of range.
    fn edges(&self, node: Node) -> impl Iterator<Item = u32> + '_ {
        let mut i = node.first as usize;
        let mut done = i == 0;
        std::iter::from_fn(move || {
            if done {
                return None;
            }
            let Some(e) = self.word(i) else {
                done = true;
                return None;
            };
            done = e & LAST != 0;
            i += 1;
            Some(e)
        })
    }

    fn len(&self) -> usize {
        self.bytes.len() / 4
    }

    fn word(&self, i: usize) -> Option<u32> {
        let b = self.bytes.get(i * 4..i * 4 + 4)?;
        Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
}

/// One node while building: its outgoing edges (letter, child id) in letter
/// order, and whether the letters reaching it spell a word.
#[derive(Default, Clone)]
struct Building {
    edges: Vec<(u8, usize)>,
    terminal: bool,
}

/// Finished nodes by shape (is a word, edges), so an identical one is reused.
type Register = HashMap<(bool, Vec<(u8, usize)>), usize>;

/// Build the minimal DAWG for `words`, which must be sorted, unique, non-empty,
/// lowercase `a-z`, and at most [`MAX_WORD_LEN`] letters.
///
/// # Errors
///
/// A [`BuildError`] naming the first line that breaks those rules, or
/// [`BuildError::TooLarge`] if the graph outgrows the edge encoding.
pub fn build(words: &[&str]) -> Result<Vec<u8>, BuildError> {
    let mut nodes = vec![Building::default()];
    let mut register = Register::new();
    // The path of the previous word that is not yet merged: (parent, child).
    let mut unchecked: Vec<(usize, usize)> = Vec::new();
    let mut prev: &[u8] = &[];

    for (n, word) in words.iter().enumerate() {
        let line = n + 1;
        let w = word.as_bytes();
        if w.is_empty() {
            return Err(BuildError::Empty { line });
        }
        if !w.iter().all(u8::is_ascii_lowercase) {
            return Err(BuildError::NotLowercase { line });
        }
        if w.len() > MAX_WORD_LEN {
            return Err(BuildError::TooLong { line });
        }
        if n > 0 && w <= prev {
            return Err(BuildError::NotSorted { line });
        }
        let common = w.iter().zip(prev).take_while(|(a, b)| a == b).count();
        minimise(&mut nodes, &mut register, &mut unchecked, common);
        let mut node = unchecked.last().map_or(0, |&(_, child)| child);
        for &b in &w[common..] {
            let child = nodes.len();
            nodes.push(Building::default());
            nodes[node].edges.push((b - b'a', child));
            unchecked.push((node, child));
            node = child;
        }
        nodes[node].terminal = true;
        prev = w;
    }
    minimise(&mut nodes, &mut register, &mut unchecked, 0);
    serialise(&nodes)
}

/// Merge the unchecked path below depth `down` into the register.
fn minimise(
    nodes: &mut [Building],
    register: &mut Register,
    unchecked: &mut Vec<(usize, usize)>,
    down: usize,
) {
    while unchecked.len() > down {
        let Some((parent, child)) = unchecked.pop() else {
            return;
        };
        let key = (nodes[child].terminal, nodes[child].edges.clone());
        if let Some(&same) = register.get(&key) {
            // The child is always the parent's newest edge: words arrive sorted.
            if let Some(last) = nodes[parent].edges.last_mut() {
                last.1 = same;
            }
        } else {
            register.insert(key, child);
        }
    }
}

/// Lay the graph out as edge runs, breadth first from the root, letters
/// ascending, so the bytes depend only on the graph.
fn serialise(nodes: &[Building]) -> Result<Vec<u8>, BuildError> {
    let mut start: HashMap<usize, u32> = HashMap::new();
    let mut order = Vec::new();
    let mut queue = VecDeque::from([0usize]);
    let mut next: u32 = 1;
    while let Some(id) = queue.pop_front() {
        let node = &nodes[id];
        if node.edges.is_empty() || start.contains_key(&id) {
            continue;
        }
        if next > MAX_CHILD {
            return Err(BuildError::TooLarge);
        }
        start.insert(id, next);
        order.push(id);
        next += node.edges.len() as u32;
        queue.extend(node.edges.iter().map(|&(_, child)| child));
    }

    let mut out = Vec::with_capacity(4 * next as usize);
    out.extend_from_slice(&MAGIC.to_le_bytes());
    for id in order {
        let edges = &nodes[id].edges;
        for (k, &(letter, child)) in edges.iter().enumerate() {
            let mut e =
                u32::from(letter) | (start.get(&child).copied().unwrap_or(0) << CHILD_SHIFT);
            if nodes[child].terminal {
                e |= TERMINAL;
            }
            if k + 1 == edges.len() {
                e |= LAST;
            }
            out.extend_from_slice(&e.to_le_bytes());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn garbage_never_panics_a_lookup() {
        // Unvalidated bytes: every pattern of a short array, odd lengths too.
        for len in 0..12usize {
            for seed in 0..64u32 {
                let bytes: Vec<u8> = (0..len)
                    .map(|i| (seed.wrapping_mul(2_654_435_761).rotate_left(i as u32) & 0xff) as u8)
                    .collect();
                let d = Dawg { bytes: &bytes };
                let _ = d.contains_str("abc");
                let _ = d.words();
                let _ = d.letters(d.root());
            }
        }
    }

    #[test]
    fn a_child_pointing_at_itself_cannot_loop_enumeration() {
        // Header, then one edge 'a' that is a word and points back at itself.
        let edge = TERMINAL | LAST | (1 << CHILD_SHIFT);
        let mut bytes = MAGIC.to_le_bytes().to_vec();
        bytes.extend_from_slice(&edge.to_le_bytes());
        let d = Dawg::from_bytes(&bytes).expect("structurally valid");
        assert_eq!(d.words().len(), MAX_WORD_LEN);
    }
}
