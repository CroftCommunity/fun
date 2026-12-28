//! Every legal play from one seat's view.
//!
//! The method is Appel and Jacobson's ("The World's Fastest Scrabble Program",
//! CACM 31(5), 1988), over the core's DAWG:
//!
//! - **Anchors.** A play must touch an existing tile, so it must cover an empty
//!   square next to one: an anchor. On an empty board the Seed is the only anchor.
//! - **Cross-checks.** For each empty square, the letters that can go there
//!   without breaking the word running across the line (all 26 if nothing is
//!   above or below it).
//! - **Left part, then extend right.** For each anchor, build every prefix that
//!   ends just left of it (from tiles already there, or from the rack over empty
//!   squares that are not themselves anchors, so no play is found twice), then
//!   extend rightwards through the anchor letter by letter, following the DAWG
//!   and the cross-checks, recording a play wherever a word ends.
//!
//! Rows are searched as they are, columns by searching the transposed board.
//! Each play found is then scored by the core's own [`evaluate`], so the engine
//! and the referee cannot disagree about a score, and named by its canonical
//! code, which also removes the duplicate a single tile gets from both passes.

use std::collections::BTreeMap;

use wordtree_core::board::{Board, Layout, Tile, SIZE};
use wordtree_core::dawg::{Dawg, Node};
use wordtree_core::game::Move;
use wordtree_core::notation::encode;
use wordtree_core::play::{evaluate, Placement, ScoredWord};
use wordtree_core::view::View;

const ALL_LETTERS: u32 = (1 << 26) - 1;

/// A legal play, as the core would score it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    /// The play, as a [`Move::Play`].
    pub mv: Move,
    /// Its canonical move code.
    pub code: String,
    /// Its score.
    pub score: u32,
    /// The words it forms, with their scores.
    pub words: Vec<ScoredWord>,
}

/// Every legal play for the seat whose view this is, highest score first, ties
/// in code order. Exchanges and passes are not listed; choosing among plays,
/// exchanges and passes is the engine's job, not the generator's.
#[must_use]
pub fn generate(view: &View) -> Vec<Candidate> {
    let Ok(board) = Board::from_rows(Layout::shipped(), &view.board) else {
        return Vec::new();
    };
    let dict = Dawg::embedded();
    let mut rack = [0u8; 27];
    for t in &view.rack {
        if let Some(n) = rack.get_mut(usize::from(t.code())) {
            *n += 1;
        }
    }

    let grid = grid_of(&board);
    let seed = board.layout().seed();
    let first = board.is_empty();
    let mut found = Vec::new();
    for transposed in [false, true] {
        let g = if transposed { transpose(&grid) } else { grid };
        let anchor_seed = if transposed { (seed.1, seed.0) } else { seed };
        let mut pass = Pass {
            dict: &dict,
            grid: g,
            cross: cross_checks(&g, &dict),
            rack,
            transposed,
            found: &mut found,
        };
        pass.run(first.then_some(anchor_seed));
    }

    let mut by_code = BTreeMap::new();
    for placements in found {
        let Ok(scored) = evaluate(&board, &placements, &dict) else {
            continue;
        };
        let mv = Move::Play(placements);
        let Ok(code) = encode(&board, &mv) else {
            continue;
        };
        by_code.entry(code.clone()).or_insert(Candidate {
            mv,
            code,
            score: scored.total,
            words: scored.words,
        });
    }
    let mut out: Vec<Candidate> = by_code.into_values().collect();
    out.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.code.cmp(&b.code)));
    out
}

type Grid = [[Option<Tile>; SIZE]; SIZE];

fn grid_of(board: &Board) -> Grid {
    let mut g = [[None; SIZE]; SIZE];
    for (r, row) in (0u8..).zip(g.iter_mut()) {
        for (c, cell) in (0u8..).zip(row.iter_mut()) {
            *cell = board.tile(r, c);
        }
    }
    g
}

fn transpose(g: &Grid) -> Grid {
    let mut t = [[None; SIZE]; SIZE];
    for (r, row) in g.iter().enumerate() {
        for (c, &cell) in row.iter().enumerate() {
            t[c][r] = cell;
        }
    }
    t
}

/// For each empty square, the letters (a bit per letter) that keep the word
/// running down through it a word. Squares with nothing above or below allow all.
fn cross_checks(g: &Grid, dict: &Dawg) -> [[u32; SIZE]; SIZE] {
    let mut cross = [[ALL_LETTERS; SIZE]; SIZE];
    for r in 0..SIZE {
        for c in 0..SIZE {
            if g[r][c].is_some() {
                continue;
            }
            let mut top = r;
            while top > 0 && g[top - 1][c].is_some() {
                top -= 1;
            }
            let mut bottom = r;
            while bottom + 1 < SIZE && g[bottom + 1][c].is_some() {
                bottom += 1;
            }
            if top == r && bottom == r {
                continue;
            }
            let mut mask = 0;
            let above = walk(dict, dict.root(), (top..r).filter_map(|i| g[i][c]));
            if let Some(node) = above {
                for letter in dict.letters(node) {
                    let Some(next) = dict.child(node, letter) else {
                        continue;
                    };
                    let below = (r + 1..=bottom).filter_map(|i| g[i][c]);
                    let end = if bottom == r {
                        Some(next)
                    } else {
                        walk(dict, next, below)
                    };
                    if end.is_some_and(Node::is_terminal) {
                        mask |= 1 << letter;
                    }
                }
            }
            cross[r][c] = mask;
        }
    }
    cross
}

fn walk(dict: &Dawg, mut node: Node, tiles: impl Iterator<Item = Tile>) -> Option<Node> {
    for t in tiles {
        node = dict.child(node, t.letter())?;
    }
    Some(node)
}

/// One direction's search over one (possibly transposed) grid.
struct Pass<'a, 'd> {
    dict: &'a Dawg<'d>,
    grid: Grid,
    cross: [[u32; SIZE]; SIZE],
    /// Tiles left: `a` to `z`, then Acorns.
    rack: [u8; 27],
    transposed: bool,
    found: &'a mut Vec<Vec<Placement>>,
}

impl Pass<'_, '_> {
    fn run(&mut self, seed: Option<(u8, u8)>) {
        let rack_total: usize = self.rack.iter().map(|&n| usize::from(n)).sum();
        if rack_total == 0 {
            return;
        }
        for r in 0..SIZE {
            for a in 0..SIZE {
                let is_anchor = match seed {
                    Some((sr, sc)) => (usize::from(sr), usize::from(sc)) == (r, a),
                    None => self.is_anchor(r, a),
                };
                if !is_anchor {
                    continue;
                }
                if a > 0 && self.grid[r][a - 1].is_some() {
                    // The left part is the tiles already there.
                    let mut start = a;
                    while start > 0 && self.grid[r][start - 1].is_some() {
                        start -= 1;
                    }
                    let prefix = (start..a).filter_map(|c| self.grid[r][c]);
                    if let Some(node) = walk(self.dict, self.dict.root(), prefix) {
                        self.extend_right(r, a, a, node, &mut Vec::new(), &mut Vec::new());
                    }
                } else {
                    let mut limit = 0;
                    while limit < a
                        && limit + 1 < rack_total
                        && self.grid[r][a - limit - 1].is_none()
                        && !self.is_anchor(r, a - limit - 1)
                        && seed.is_none_or(|(sr, sc)| {
                            (usize::from(sr), usize::from(sc)) != (r, a - limit - 1)
                        })
                    {
                        limit += 1;
                    }
                    self.left_part(r, a, self.dict.root(), limit, &mut Vec::new());
                }
            }
        }
    }

    fn is_anchor(&self, r: usize, c: usize) -> bool {
        if self.grid[r][c].is_some() {
            return false;
        }
        let occupied = |r: Option<usize>, c: Option<usize>| match (r, c) {
            (Some(r), Some(c)) if r < SIZE && c < SIZE => self.grid[r][c].is_some(),
            _ => false,
        };
        occupied(r.checked_sub(1), Some(c))
            || occupied(Some(r + 1), Some(c))
            || occupied(Some(r), c.checked_sub(1))
            || occupied(Some(r), Some(c + 1))
    }

    /// Try every left part of up to `limit` rack tiles ending just left of anchor `a`.
    fn left_part(&mut self, r: usize, a: usize, node: Node, limit: usize, left: &mut Vec<Tile>) {
        self.extend_right(r, a, a, node, left, &mut Vec::new());
        if limit == 0 {
            return;
        }
        for letter in self.dict.letters(node) {
            let Some(next) = self.dict.child(node, letter) else {
                continue;
            };
            for acorn in [false, true] {
                let slot = if acorn { 26 } else { usize::from(letter) };
                if self.rack[slot] == 0 {
                    continue;
                }
                self.rack[slot] -= 1;
                left.push(Tile::new(letter, acorn));
                self.left_part(r, a, next, limit - 1, left);
                left.pop();
                self.rack[slot] += 1;
            }
        }
    }

    /// Extend the word through column `col` onwards, `node` being the DAWG node
    /// for every letter so far. `left` are the rack tiles placed left of anchor
    /// `a`; `right` the ones placed from `a` on.
    fn extend_right(
        &mut self,
        r: usize,
        a: usize,
        col: usize,
        node: Node,
        left: &mut Vec<Tile>,
        right: &mut Vec<(usize, Tile)>,
    ) {
        if col >= SIZE {
            if col > a && node.is_terminal() {
                self.record(r, a, left, right);
            }
            return;
        }
        if let Some(t) = self.grid[r][col] {
            if let Some(next) = self.dict.child(node, t.letter()) {
                self.extend_right(r, a, col + 1, next, left, right);
            }
            return;
        }
        if col > a && node.is_terminal() {
            self.record(r, a, left, right);
        }
        let allowed = self.cross[r][col];
        for letter in self.dict.letters(node) {
            if allowed & (1 << letter) == 0 {
                continue;
            }
            let Some(next) = self.dict.child(node, letter) else {
                continue;
            };
            for acorn in [false, true] {
                let slot = if acorn { 26 } else { usize::from(letter) };
                if self.rack[slot] == 0 {
                    continue;
                }
                self.rack[slot] -= 1;
                right.push((col, Tile::new(letter, acorn)));
                self.extend_right(r, a, col + 1, next, left, right);
                right.pop();
                self.rack[slot] += 1;
            }
        }
    }

    fn record(&mut self, r: usize, a: usize, left: &[Tile], right: &[(usize, Tile)]) {
        let start = a - left.len();
        let squares = left
            .iter()
            .enumerate()
            .map(|(i, &t)| (start + i, t))
            .chain(right.iter().copied());
        let placements = squares
            .map(|(c, t)| {
                let (row, col) = if self.transposed { (c, r) } else { (r, c) };
                Placement::new(row as u8, col as u8, t.letter(), t.is_acorn())
            })
            .collect();
        self.found.push(placements);
    }
}
