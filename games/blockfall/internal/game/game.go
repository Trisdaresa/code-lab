// Package main — 2048 logic. No rendering here on purpose: every rule below is
// unit-testable and simulatable without a window, which is how this game is
// verified on a machine that cannot run the Windows build.
package game

import "math/rand"

const Size = 4

type Dir int

const (
	Left Dir = iota
	Right
	Up
	Down
)

type Pos struct{ R, C int }

type Board struct {
	cells [Size][Size]int
}

func (b *Board) At(r, c int) int { return b.cells[r][c] }

func (b *Board) Set(r, c, v int) { b.cells[r][c] = v }

// Sum is the total of all tile values. A merge preserves it (2+2 -> 4), so the
// only way it grows is a spawn — the invariant the simulation test checks.
func (b *Board) Sum() int {
	s := 0
	for r := 0; r < Size; r++ {
		for c := 0; c < Size; c++ {
			s += b.cells[r][c]
		}
	}
	return s
}

func (b *Board) Max() int {
	m := 0
	for r := 0; r < Size; r++ {
		for c := 0; c < Size; c++ {
			if b.cells[r][c] > m {
				m = b.cells[r][c]
			}
		}
	}
	return m
}

func (b *Board) Empty() []Pos {
	var out []Pos
	for r := 0; r < Size; r++ {
		for c := 0; c < Size; c++ {
			if b.cells[r][c] == 0 {
				out = append(out, Pos{r, c})
			}
		}
	}
	return out
}

// Spawn puts a 2 (90%) or a 4 (10%) in a uniformly chosen empty cell.
// Returns false when the board is full.
func (b *Board) Spawn(rng *rand.Rand) bool {
	empty := b.Empty()
	if len(empty) == 0 {
		return false
	}
	p := empty[rng.Intn(len(empty))]
	v := 2
	if rng.Intn(10) == 0 {
		v = 4
	}
	b.cells[p.R][p.C] = v
	return true
}

// Reset clears the board and seeds two tiles, as the real game starts.
func (b *Board) Reset(rng *rand.Rand) {
	b.cells = [Size][Size]int{}
	b.Spawn(rng)
	b.Spawn(rng)
}

// index maps a line position to board coordinates for a given direction, so the
// merge code runs once instead of four times.
func (b *Board) coords(d Dir, line, i int) (r, c int) {
	switch d {
	case Left:
		return line, i
	case Right:
		return line, Size - 1 - i
	case Up:
		return i, line
	default: // Down
		return Size - 1 - i, line
	}
}

// Move slides and merges one step in direction d. It reports whether anything
// moved and how many points the merges scored this move.
func (b *Board) Move(d Dir) (changed bool, gained int) {
	var next [Size][Size]int

	for line := 0; line < Size; line++ {
		// Pull the line out, in the order it should be filled.
		vals := make([]int, 0, Size)
		for i := 0; i < Size; i++ {
			r, c := b.coords(d, line, i)
			if v := b.cells[r][c]; v != 0 {
				vals = append(vals, v)
			}
		}

		// Merge equal neighbours, once per tile.
		merged := make([]int, 0, Size)
		for i := 0; i < len(vals); i++ {
			if i+1 < len(vals) && vals[i] == vals[i+1] {
				v := vals[i] * 2
				merged = append(merged, v)
				gained += v
				i++ // consume the partner; a tile cannot merge twice
				continue
			}
			merged = append(merged, vals[i])
		}

		// Pad and write back.
		for i := 0; i < Size; i++ {
			r, c := b.coords(d, line, i)
			v := 0
			if i < len(merged) {
				v = merged[i]
			}
			next[r][c] = v
			if v != b.cells[r][c] {
				changed = true
			}
		}
	}

	b.cells = next
	return changed, gained
}

// CanMove is true while there is an empty cell or an adjacent equal pair.
func (b *Board) CanMove() bool {
	for r := 0; r < Size; r++ {
		for c := 0; c < Size; c++ {
			v := b.cells[r][c]
			if v == 0 {
				return true
			}
			if c+1 < Size && b.cells[r][c+1] == v {
				return true
			}
			if r+1 < Size && b.cells[r+1][c] == v {
				return true
			}
		}
	}
	return false
}

// Load sets a board from rows, for tests and for the undo buffer.
func (b *Board) Load(rows [Size][Size]int) { b.cells = rows }

func (b *Board) Snapshot() [Size][Size]int { return b.cells }
