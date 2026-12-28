//! Browser binding over [`wordtree_core`] + [`wordtree_solver`]: raw C-ABI +
//! serde-JSON, no `wasm-bindgen` (the `cribbage-wasm` pattern).
//!
//! The module holds **one** game: the human in seat A, the engine in seat B, the
//! seed deciding who opens. Because the game hides information:
//!
//! - **There is no state export.** [`view_json`] returns the **human's** `View`:
//!   their rack, the board, both scores, how many tiles the engine holds and how
//!   many are in the bag, and counts of the tiles they have not seen. The
//!   engine's rack (until the game ends) and the bag order are in no buffer this
//!   module writes.
//! - **The engine reasons over its own view.** [`live_move`] builds seat B's
//!   `View` and calls the solver, whose source a test pins to never name the full
//!   state.
//!
//! Text crosses the boundary through two buffers: the host writes UTF-8 into the
//! input buffer ([`in_ptr`], [`in_cap`]) and passes its length; results come back
//! in the output buffer (pointer returned, [`out_len`] bytes). Tiles are one
//! character: `a-z` a lettered tile, `A-Z` an Acorn standing as that letter, `?`
//! an Acorn in a rack. Staged placements are `r,c,L` joined by `;`.
//!
//! **Never panics** (a wasm panic aborts the module): every fallible path maps to
//! a status code or an empty / `"null"` buffer.

#![warn(missing_docs)]

use pond_outcome::{attest, Outcome};
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;
use serde::Serialize;
use wordtree_core::board::{Layout, SIZE};
use wordtree_core::dawg::Dawg;
use wordtree_core::game::{EndReason, GameState, Move, RackTile, Seat, Turn};
use wordtree_core::hash::state_hash;
use wordtree_core::notation::encode;
use wordtree_core::outcome::WordTree;
use wordtree_core::play::{evaluate, Placement, FULL_BLOOM};
use wordtree_core::tiles::{ACORNS, TILES};
use wordtree_core::view::View;
use wordtree_core::{LEXICON_VERSION, RACK_SIZE};
use wordtree_solver::engine::{live_move as engine_move, Level};
use wordtree_solver::tutor::{assess, score_line, value_line, MoveClass};

/// The human's seat. The engine takes the other.
const HUMAN: Seat = Seat::A;

/// Input buffer capacity in bytes: a resumed game's codes, one per line, fit.
const IN_CAP: usize = 8192;

/// Options listed by [`tutor_json`].
const TUTOR_OPTIONS: usize = 8;

struct Session {
    seed: u64,
    state: GameState,
    moves: Vec<String>,
    rng: ChaCha20Rng,
    assisted: bool,
    last_error: String,
    last: Option<LastView>,
}

static mut STATE: Option<Session> = None;
static mut OUT: Vec<u8> = Vec::new();
static mut IN: [u8; IN_CAP] = [0; IN_CAP];

fn session_mut() -> Option<&'static mut Session> {
    // SAFETY: single-threaded wasm; host calls are sequential.
    unsafe { (*core::ptr::addr_of_mut!(STATE)).as_mut() }
}

fn set_out(bytes: Vec<u8>) -> *const u8 {
    // SAFETY: single-threaded; the host reads OUT (ptr + out_len) between calls.
    unsafe {
        let p = core::ptr::addr_of_mut!(OUT);
        (*p) = bytes;
        (*p).as_ptr()
    }
}

fn set_out_str(s: &str) -> *const u8 {
    set_out(s.as_bytes().to_vec())
}

fn set_out_json<T: Serialize>(value: &T) -> *const u8 {
    match serde_json::to_vec(value) {
        Ok(bytes) => set_out(bytes),
        Err(_) => set_out_str("null"),
    }
}

/// The first `len` bytes of the input buffer as text, or `""` if not UTF-8.
fn input(len: u32) -> String {
    let n = (len as usize).min(IN_CAP);
    // SAFETY: single-threaded; the host filled IN before this call, `n` is
    // within its capacity, and nothing writes IN while this slice is alive.
    let bytes: &[u8] =
        unsafe { core::slice::from_raw_parts(core::ptr::addr_of!(IN).cast::<u8>(), n) };
    std::str::from_utf8(bytes)
        .map(str::to_owned)
        .unwrap_or_default()
}

/// Length in bytes of the last value written to the output buffer.
#[no_mangle]
pub extern "C" fn out_len() -> u32 {
    // SAFETY: single-threaded read of the static buffer's length.
    unsafe { u32::try_from((*core::ptr::addr_of!(OUT)).len()).unwrap_or(0) }
}

/// Pointer to the input buffer the host writes text into.
#[no_mangle]
pub extern "C" fn in_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(IN).cast::<u8>()
}

/// Capacity of the input buffer, in bytes.
#[no_mangle]
pub extern "C" fn in_cap() -> u32 {
    IN_CAP as u32
}

/// The lexicon version a record made now carries (its envelope version).
#[no_mangle]
pub extern "C" fn lexicon_version() -> u32 {
    LEXICON_VERSION
}

// --- lifecycle ----------

/// Start a fresh game for `seed`: the human in seat A, the engine in seat B.
#[no_mangle]
pub extern "C" fn new_game(seed_lo: u32, seed_hi: u32) {
    let seed = (u64::from(seed_hi) << 32) | u64::from(seed_lo);
    // SAFETY: single-threaded; replaces the held session.
    unsafe {
        *core::ptr::addr_of_mut!(STATE) = Some(Session {
            seed,
            state: GameState::new(seed),
            moves: Vec::new(),
            rng: ChaCha20Rng::seed_from_u64(seed),
            assisted: false,
            last_error: String::new(),
            last: None,
        });
    }
}

/// Replay the codes in the input buffer (one per line) onto the current game,
/// as Continue does. Returns how many were applied; refused codes are skipped,
/// exactly as verification skips them.
#[no_mangle]
pub extern "C" fn load_moves(len: u32) -> u32 {
    let text = input(len);
    let mut applied = 0;
    for code in text.split('\n').filter(|c| !c.is_empty()) {
        if apply_code(code) == 0 {
            applied += 1;
        }
    }
    applied
}

// --- the board's fixed facts ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LayoutView {
    rows: Vec<String>,
    seed: [u8; 2],
    values: Vec<u8>,
    counts: Vec<u8>,
    acorns: u32,
    full_bloom: u32,
    rack_size: usize,
}

/// The board layout (one character per square: `.` plain, `S` Seed, `l` Leaf,
/// `b` Blossom, `B` Branch, `C` Crown), the letter values and counts, Acorns,
/// Full Bloom and the rack size.
#[no_mangle]
pub extern "C" fn layout_json() -> *const u8 {
    let layout = Layout::shipped();
    let (sr, sc) = layout.seed();
    set_out_json(&LayoutView {
        rows: layout.to_text().lines().map(str::to_owned).collect(),
        seed: [sr, sc],
        values: TILES.iter().map(|t| t.value).collect(),
        counts: TILES.iter().map(|t| t.count).collect(),
        acorns: ACORNS,
        full_bloom: FULL_BLOOM,
        rack_size: RACK_SIZE,
    })
}

// --- the view ----------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct WordView {
    text: String,
    score: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LastView {
    /// 1 = you, 2 = the engine.
    seat: u8,
    code: String,
    /// `play` | `exchange` | `pass`.
    kind: &'static str,
    score: u32,
    words: Vec<WordView>,
    /// The squares a play filled, `[row, col]`.
    squares: Vec<[u8; 2]>,
    /// How many tiles an exchange returned (never which, for the engine's).
    exchanged: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UiView {
    /// 1 = your move, 2 = the engine's.
    to_move: u8,
    /// 1 = you opened, 2 = the engine did.
    opener: u8,
    /// `[you, the engine]`.
    scores: [i32; 2],
    rack: String,
    opponent_rack_len: usize,
    /// The engine's rack, only once the game is over.
    opponent_rack: Option<String>,
    bag_len: usize,
    /// Tiles you have not seen, `a` to `z` then Acorns, as counts.
    unseen: Vec<u8>,
    /// Rows of the board: `.` empty, `a-z`, `A-Z` an Acorn.
    board: Vec<String>,
    scoreless_turns: u8,
    /// -1 ongoing, 0 draw, 1 you won, 2 the engine won.
    result: i32,
    /// `wentOut` | `stalled` once over.
    end_reason: Option<&'static str>,
    /// 1 or 2: who went out, if anyone.
    went_out: Option<u8>,
    last: Option<LastView>,
    moves: usize,
}

const fn seat_code(seat: Seat) -> u8 {
    match seat {
        Seat::A => 1,
        Seat::B => 2,
    }
}

fn rack_text(rack: &[RackTile]) -> String {
    rack.iter()
        .map(|t| match t {
            RackTile::Letter(l) => char::from(b'a' + (*l).min(25)),
            RackTile::Acorn => '?',
        })
        .collect()
}

fn result_of(state: &GameState) -> i32 {
    match state.end() {
        None => -1,
        Some(e) => match e.winner {
            None => 0,
            Some(w) => i32::from(seat_code(w)),
        },
    }
}

/// The human's view of the game, or `"null"` with no game.
#[no_mangle]
pub extern "C" fn view_json() -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("null");
    };
    let v = View::for_seat(&s.state, HUMAN);
    let end = s.state.end();
    set_out_json(&UiView {
        to_move: seat_code(v.to_move),
        opener: seat_code(v.opener),
        scores: v.scores,
        rack: rack_text(&v.rack),
        opponent_rack_len: v.opponent_rack_len,
        opponent_rack: v.opponent_rack.as_deref().map(rack_text),
        bag_len: v.bag_len,
        unseen: v.unseen.to_vec(),
        board: v.board,
        scoreless_turns: v.scoreless_turns,
        result: result_of(&s.state),
        end_reason: end.map(|e| match e.reason {
            EndReason::WentOut(_) => "wentOut",
            EndReason::Stalled => "stalled",
        }),
        went_out: end.and_then(|e| match e.reason {
            EndReason::WentOut(seat) => Some(seat_code(seat)),
            EndReason::Stalled => None,
        }),
        last: s.last.clone(),
        moves: s.moves.len(),
    })
}

/// The move codes played so far, as a JSON array (for Continue and the record).
#[no_mangle]
pub extern "C" fn moves_json() -> *const u8 {
    match session_mut() {
        Some(s) => set_out_json(&s.moves),
        None => set_out_str("[]"),
    }
}

/// The current state hash, or `""` with no game.
#[no_mangle]
pub extern "C" fn current_hash() -> *const u8 {
    match session_mut() {
        Some(s) => set_out_str(&state_hash(&s.state)),
        None => set_out_str(""),
    }
}

/// -1 ongoing (or no game), 0 draw, 1 you won, 2 the engine won.
#[no_mangle]
pub extern "C" fn result_code() -> i32 {
    session_mut().map_or(-1, |s| result_of(&s.state))
}

/// 1 when it is your move, 2 the engine's, 0 with no game or once over.
#[no_mangle]
pub extern "C" fn to_move() -> u32 {
    match session_mut() {
        Some(s) if s.state.end().is_none() => u32::from(seat_code(s.state.to_move())),
        _ => 0,
    }
}

// --- staging: the glow and the preview ----------

/// Parse `r,c` pairs joined by `;`. Malformed pieces are dropped.
fn parse_squares(text: &str) -> Vec<(u8, u8)> {
    text.split(';')
        .filter_map(|p| {
            let (r, c) = p.split_once(',')?;
            Some((r.trim().parse().ok()?, c.trim().parse().ok()?))
        })
        .collect()
}

/// Parse `r,c,L` placements joined by `;`, or `None` if any piece is malformed.
fn parse_placements(text: &str) -> Option<Vec<Placement>> {
    text.split(';')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let mut it = p.split(',');
            let (r, c, l) = (it.next()?, it.next()?, it.next()?);
            if it.next().is_some() {
                return None;
            }
            let mut chars = l.chars();
            let (Some(ch), None) = (chars.next(), chars.next()) else {
                return None;
            };
            if !ch.is_ascii_alphabetic() {
                return None;
            }
            Some(Placement::new(
                r.parse().ok()?,
                c.parse().ok()?,
                ch.to_ascii_lowercase() as u8 - b'a',
                ch.is_ascii_uppercase(),
            ))
        })
        .collect()
}

/// The squares the next tile may go on, given the squares staged so far (input
/// buffer, `r,c;r,c`), as a JSON array of `[row, col]`. The core decides.
#[no_mangle]
pub extern "C" fn next_squares_json(len: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("[]");
    };
    let staged = parse_squares(&input(len));
    let squares: Vec<[u8; 2]> = s
        .state
        .board()
        .next_squares(&staged, s.state.rack(HUMAN).len())
        .into_iter()
        .map(|(r, c)| [r, c])
        .collect();
    set_out_json(&squares)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewView {
    ok: bool,
    /// Why not, in words, when not ok.
    error: Option<String>,
    /// A word in the play that is not in the dictionary, for underlining.
    bad_word: Option<String>,
    total: u32,
    full_bloom: bool,
    words: Vec<WordView>,
}

/// Score the staged placements (input buffer, `r,c,L;...`) on the current
/// board without playing them.
#[no_mangle]
pub extern "C" fn preview_json(len: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("null");
    };
    let Some(placements) = parse_placements(&input(len)) else {
        return set_out_json(&PreviewView {
            ok: false,
            error: Some("not a placement".to_owned()),
            bad_word: None,
            total: 0,
            full_bloom: false,
            words: Vec::new(),
        });
    };
    let view = match evaluate(s.state.board(), &placements, &Dawg::embedded()) {
        Ok(scored) => PreviewView {
            ok: true,
            error: None,
            bad_word: None,
            total: scored.total,
            full_bloom: scored.full_bloom,
            words: scored
                .words
                .into_iter()
                .map(|w| WordView {
                    text: w.text,
                    score: w.score,
                })
                .collect(),
        },
        Err(e) => PreviewView {
            ok: false,
            bad_word: match &e {
                wordtree_core::play::PlayError::NotAWord(w) => Some(w.clone()),
                _ => None,
            },
            error: Some(e.to_string()),
            total: 0,
            full_bloom: false,
            words: Vec::new(),
        },
    };
    set_out_json(&view)
}

// --- moves ----------

fn last_of(seat: Seat, code: &str, mv: &Move, turn: &Turn) -> LastView {
    let (kind, squares, exchanged) = match mv {
        Move::Play(ps) => ("play", ps.iter().map(|p| [p.row, p.col]).collect(), 0),
        Move::Exchange(ts) => ("exchange", Vec::new(), ts.len()),
        Move::Pass => ("pass", Vec::new(), 0),
    };
    LastView {
        seat: seat_code(seat),
        code: code.to_owned(),
        kind,
        score: turn.score,
        words: turn
            .words
            .iter()
            .map(|w| WordView {
                text: w.text.clone(),
                score: w.score,
            })
            .collect(),
        squares,
        exchanged,
    }
}

/// Apply a canonical code for the seat to move: `0` applied, `1` refused (see
/// [`last_error`]), `2` no game or over.
fn apply_code(code: &str) -> u32 {
    let Some(s) = session_mut() else { return 2 };
    if s.state.end().is_some() {
        return 2;
    }
    let seat = s.state.to_move();
    let Ok(mv) = wordtree_core::notation::decode(s.state.board(), code) else {
        "not a move code".clone_into(&mut s.last_error);
        return 1;
    };
    match s.state.apply(&mv) {
        Ok(turn) => {
            s.last = Some(last_of(seat, code, &mv, &turn));
            s.moves.push(code.to_owned());
            s.last_error.clear();
            0
        }
        Err(e) => {
            s.last_error = e.to_string();
            1
        }
    }
}

/// Apply the canonical code in the input buffer (a play, `x:...` or `-`).
/// `0` applied, `1` refused, `2` no game or over.
#[no_mangle]
pub extern "C" fn play_code(len: u32) -> u32 {
    apply_code(&input(len))
}

/// Play the staged placements in the input buffer (`r,c,L;...`): encoded to
/// their canonical code, then applied. `0` applied, `1` refused, `2` no game or over.
#[no_mangle]
pub extern "C" fn play_tiles(len: u32) -> u32 {
    let Some(s) = session_mut() else { return 2 };
    let Some(placements) = parse_placements(&input(len)) else {
        "not a placement".clone_into(&mut s.last_error);
        return 1;
    };
    match encode(s.state.board(), &Move::Play(placements)) {
        Ok(code) => apply_code(&code),
        Err(e) => {
            s.last_error = e.to_string();
            1
        }
    }
}

/// The canonical code for the staged placements in the input buffer
/// (`r,c,L;...`) on the current board, or `""` if they have none (not one
/// unbroken line, malformed). For the tutor, which judges a play before it is made.
#[no_mangle]
pub extern "C" fn staged_code(len: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("");
    };
    let code = parse_placements(&input(len))
        .and_then(|ps| encode(s.state.board(), &Move::Play(ps)).ok())
        .unwrap_or_default();
    set_out_str(&code)
}

/// Why the last move was refused, in words (`""` after a success).
#[no_mangle]
pub extern "C" fn last_error() -> *const u8 {
    match session_mut() {
        Some(s) => {
            let e = s.last_error.clone();
            set_out_str(&e)
        }
        None => set_out_str(""),
    }
}

/// The engine's move at `level` (`0..3`) for the seat to move, over that seat's
/// own view: its code, or `""` when there is no move (no game, over). Does not
/// apply it.
#[no_mangle]
pub extern "C" fn live_move(level: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("");
    };
    let view = View::for_seat(&s.state, s.state.to_move());
    match engine_move(&view, Level::from_code(level), &mut s.rng) {
        Some(choice) => set_out_str(&choice.code),
        None => set_out_str(""),
    }
}

// --- the tutor ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OptionView {
    code: String,
    score: u32,
    /// Tenths of a point.
    equity: i32,
    regret: i32,
    quality: &'static str,
    words: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TutorView {
    options: Vec<OptionView>,
    best_score: Option<OptionView>,
    score_exact: bool,
    value_exact: bool,
}

const fn quality_name(q: MoveClass) -> &'static str {
    match q {
        MoveClass::Best => "best",
        MoveClass::Close => "close",
        MoveClass::Loose => "loose",
        MoveClass::Blunder => "blunder",
    }
}

fn option_view(o: &wordtree_solver::tutor::Assessed) -> OptionView {
    OptionView {
        code: o.code.clone(),
        score: o.score,
        equity: o.equity,
        regret: o.regret,
        quality: quality_name(o.quality),
        words: o.words.clone(),
    }
}

/// Your best options by the engine's reckoning, or `"null"` off your turn.
#[no_mangle]
pub extern "C" fn tutor_json() -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("null");
    };
    if s.state.end().is_some() || s.state.to_move() != HUMAN {
        return set_out_str("null");
    }
    let r = assess(&View::for_seat(&s.state, HUMAN));
    set_out_json(&TutorView {
        options: r
            .options
            .iter()
            .take(TUTOR_OPTIONS)
            .map(option_view)
            .collect(),
        best_score: r.best_score_play.as_ref().map(option_view),
        score_exact: r.score_exact,
        value_exact: r.value_exact,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssessView {
    code: String,
    quality: &'static str,
    regret: i32,
    /// The exact score fact, for a play.
    score_line: Option<String>,
    /// The engine's hedged opinion.
    value_line: &'static str,
    score_exact: bool,
    value_exact: bool,
}

/// The engine's assessment of the code in the input buffer, for your current
/// turn, or `"null"` if it is not one of your options.
#[no_mangle]
pub extern "C" fn assess_json(len: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("null");
    };
    if s.state.end().is_some() || s.state.to_move() != HUMAN {
        return set_out_str("null");
    }
    let code = input(len);
    let r = assess(&View::for_seat(&s.state, HUMAN));
    let Some(o) = r.options.iter().find(|o| o.code == code) else {
        return set_out_str("null");
    };
    set_out_json(&AssessView {
        code: o.code.clone(),
        quality: quality_name(o.quality),
        regret: o.regret,
        score_line: score_line(&r, &code),
        value_line: value_line(o.quality),
        score_exact: r.score_exact,
        value_exact: r.value_exact,
    })
}

// --- outcome ----------

/// Record that assistance (a hint or the tutor) was used.
#[no_mangle]
pub extern "C" fn mark_assistance() {
    if let Some(s) = session_mut() {
        s.assisted = true;
    }
}

/// The `pond-outcome` record as a `pond-docformat` document, or `"null"`.
/// `Won` means you (seat A) finished ahead; `Lost` a finished game you did not
/// win (a draw included; the page reads the draw from the replay);
/// `Abandoned` an unfinished one. `declare` 0 opts out of declaring assistance.
#[no_mangle]
pub extern "C" fn outcome_json(declare: u32) -> *const u8 {
    let Some(s) = session_mut() else {
        return set_out_str("null");
    };
    let result = match s.state.end() {
        Some(e) if e.winner == Some(HUMAN) => Outcome::Won,
        Some(_) => Outcome::Lost,
        None => Outcome::Abandoned,
    };
    let assistance = if declare != 0 { Some(s.assisted) } else { None };
    let mut record = attest::<WordTree>(s.seed, s.moves.clone(), result, assistance);
    record.result = result;
    match pond_outcome::to_doc::<WordTree>(&record) {
        Ok(bytes) => set_out(bytes),
        Err(_) => set_out_str("null"),
    }
}

/// Squares per side (13).
#[no_mangle]
pub extern "C" fn board_size() -> u32 {
    SIZE as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn lock() -> std::sync::MutexGuard<'static, ()> {
        LOCK.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn out() -> String {
        // SAFETY: single-threaded under LOCK; reads the buffer the last call wrote.
        unsafe { String::from_utf8_lossy(&(*core::ptr::addr_of!(OUT))).into_owned() }
    }

    fn put(text: &str) -> u32 {
        let bytes = text.as_bytes();
        // SAFETY: single-threaded under LOCK; writes within capacity.
        unsafe {
            let p = in_ptr();
            core::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len().min(IN_CAP));
        }
        bytes.len() as u32
    }

    fn json(f: extern "C" fn() -> *const u8) -> serde_json::Value {
        f();
        serde_json::from_str(&out()).expect("JSON")
    }

    /// Drive one game: the engine plays both seats.
    fn play_out(level: u32) -> u32 {
        let mut n = 0;
        while result_code() == -1 {
            live_move(level);
            let code = out();
            assert!(!code.is_empty(), "a move on turn");
            assert_eq!(
                play_code(put(&code)),
                0,
                "the engine's own move {code} is legal"
            );
            n += 1;
            assert!(n < 400);
        }
        n
    }

    #[test]
    fn a_whole_game_runs_through_the_binding() {
        let _g = lock();
        new_game(3, 0);
        let moves = play_out(3);
        assert!(moves > 10);
        assert_ne!(result_code(), -1);
        assert_eq!(to_move(), 0);
        let v = json(view_json);
        assert!(v["endReason"].is_string());
        assert!(v["opponentRack"].is_string(), "shown once over");
    }

    #[test]
    fn the_view_never_holds_the_engines_rack_mid_game() {
        let _g = lock();
        new_game(8, 0);
        let v = json(view_json);
        assert!(v["opponentRack"].is_null());
        assert_eq!(v["opponentRackLen"], 7);
        assert!(v.get("bag").is_none(), "no bag order field at all");
        let text = out();
        for forbidden in ["\"bag\"", "racks", "bagTiles"] {
            assert!(!text.contains(forbidden), "{forbidden} in {text}");
        }
    }

    #[test]
    fn the_record_verifies_and_carries_the_lexicon_version() {
        let _g = lock();
        new_game(5, 0);
        play_out(3);
        outcome_json(1);
        let doc: serde_json::Value = serde_json::from_str(&out()).expect("a document");
        assert_eq!(doc["kind"], "wordtree");
        assert_eq!(doc["version"], LEXICON_VERSION);
        let record: pond_outcome::Record<String> =
            serde_json::from_value(doc["payload"].clone()).expect("a record");
        assert!(pond_outcome::verify::<WordTree>(&record).ok);
        let won = result_code() == 1;
        assert_eq!(record.result == Outcome::Won, won);
        assert_eq!(record.assistance, Some(false));
    }

    #[test]
    fn load_moves_resumes_a_game_exactly() {
        let _g = lock();
        new_game(6, 0);
        for _ in 0..6 {
            live_move(3);
            let code = out();
            play_code(put(&code));
        }
        moves_json();
        let codes: Vec<String> = serde_json::from_str(&out()).expect("codes");
        current_hash();
        let before = out();
        new_game(6, 0);
        assert_eq!(load_moves(put(&codes.join("\n"))), 6);
        current_hash();
        assert_eq!(out(), before);
    }

    #[test]
    fn staging_glows_the_seed_line_and_previews_score() {
        let _g = lock();
        new_game(1, 0);
        next_squares_json(put(""));
        let glow: Vec<[u8; 2]> = serde_json::from_str(&out()).expect("squares");
        assert_eq!(glow.len(), 25);
        preview_json(put("6,6,a;6,7,t"));
        let p: serde_json::Value = serde_json::from_str(&out()).expect("preview");
        assert_eq!(p["ok"], true);
        assert_eq!(p["words"][0]["text"], "at");
        preview_json(put("6,6,x;6,7,q"));
        let p: serde_json::Value = serde_json::from_str(&out()).expect("preview");
        assert_eq!(
            (p["ok"].clone(), p["badWord"].clone()),
            (false.into(), "xq".into())
        );
        preview_json(put("6,6,1"));
        let p: serde_json::Value = serde_json::from_str(&out()).expect("preview");
        assert_eq!(p["ok"], false);
    }

    #[test]
    fn a_refused_move_explains_itself_and_changes_nothing() {
        let _g = lock();
        new_game(2, 0);
        current_hash();
        let before = out();
        assert_eq!(play_code(put("6,6,d:")), 1);
        last_error();
        assert_eq!(out(), "not a move code");
        assert_eq!(play_tiles(put("0,0,a;0,1,t")), 1);
        last_error();
        assert!(!out().is_empty());
        current_hash();
        assert_eq!(out(), before);
    }

    #[test]
    fn the_tutor_speaks_only_on_your_turn() {
        let _g = lock();
        new_game(4, 0);
        if to_move() != 1 {
            live_move(3);
            let code = out();
            play_code(put(&code));
        }
        let t = json(tutor_json);
        assert_eq!(t["scoreExact"], true);
        assert_eq!(t["valueExact"], false);
        let best = t["options"][0]["code"].as_str().expect("a code").to_owned();
        assess_json(put(&best));
        let a: serde_json::Value = serde_json::from_str(&out()).expect("assessment");
        assert_eq!(a["quality"], "best");
        assert!(a["valueLine"]
            .as_str()
            .is_some_and(|l| l.contains("engine")));
        play_code(put(&best));
        assert_eq!(
            json(tutor_json),
            serde_json::Value::Null,
            "the engine's turn"
        );
    }

    #[test]
    fn staged_tiles_name_their_canonical_code() {
        let _g = lock();
        new_game(1, 0);
        staged_code(put("6,7,t;6,6,a"));
        assert_eq!(out(), "6,6,a:at");
        staged_code(put("6,6,a;7,7,t"));
        assert_eq!(out(), "", "not one line");
    }

    #[test]
    fn nothing_panics_without_a_game() {
        let _g = lock();
        // SAFETY: single-threaded under LOCK; clears the session.
        unsafe { *core::ptr::addr_of_mut!(STATE) = None };
        assert_eq!(result_code(), -1);
        assert_eq!(to_move(), 0);
        live_move(3);
        assert_eq!(out(), "");
        assert_eq!(play_code(put("-")), 2);
        view_json();
        assert_eq!(out(), "null");
        outcome_json(1);
        assert_eq!(out(), "null");
    }
}
