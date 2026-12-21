package game

import (
	"math/rand"
	"testing"
)

func board(rows [Size][Size]int) *Board {
	b := &Board{}
	b.Load(rows)
	return b
}

func row(b *Board, r int) [Size]int {
	var out [Size]int
	for c := 0; c < Size; c++ {
		out[c] = b.At(r, c)
	}
	return out
}

func TestMergeLeft(t *testing.T) {
	b := board([Size][Size]int{{2, 2, 0, 0}})
	changed, gained := b.Move(Left)
	if !changed || gained != 4 {
		t.Fatalf("changed=%v gained=%d, want true/4", changed, gained)
	}
	if got := row(b, 0); got != [Size]int{4, 0, 0, 0} {
		t.Fatalf("row = %v", got)
	}
}

func TestDoublePairMergesTwiceButEachTileOnce(t *testing.T) {
	b := board([Size][Size]int{{2, 2, 2, 2}})
	_, gained := b.Move(Left)
	if gained != 8 {
		t.Fatalf("gained = %d, want 8", gained)
	}
	if got := row(b, 0); got != [Size]int{4, 4, 0, 0} {
		t.Fatalf("row = %v", got)
	}
}

func TestMergeIsNotTransitive(t *testing.T) {
	// 2,2,4 must become 4,4 — never 8.
	b := board([Size][Size]int{{2, 2, 4, 0}})
	_, gained := b.Move(Left)
	if gained != 4 {
		t.Fatalf("gained = %d, want 4", gained)
	}
	if got := row(b, 0); got != [Size]int{4, 4, 0, 0} {
		t.Fatalf("row = %v", got)
	}
}

func TestFourAndEight(t *testing.T) {
	b := board([Size][Size]int{{4, 4, 8, 8}})
	_, gained := b.Move(Left)
	if gained != 24 {
		t.Fatalf("gained = %d, want 24", gained)
	}
	if got := row(b, 0); got != [Size]int{8, 16, 0, 0} {
		t.Fatalf("row = %v", got)
	}
}

func TestMoveRightFillsFromRight(t *testing.T) {
	b := board([Size][Size]int{{2, 0, 2, 4}})
	b.Move(Right)
	if got := row(b, 0); got != [Size]int{0, 0, 4, 4} {
		t.Fatalf("row = %v", got)
	}
}

func TestMoveUpAndDown(t *testing.T) {
	b := board([Size][Size]int{
		{2, 0, 0, 0},
		{2, 0, 0, 0},
		{4, 0, 0, 0},
		{4, 0, 0, 0},
	})
	_, gained := b.Move(Up)
	if gained != 12 {
		t.Fatalf("up gained = %d, want 12", gained)
	}
	var col [Size]int
	for r := 0; r < Size; r++ {
		col[r] = b.At(r, 0)
	}
	if col != [Size]int{4, 8, 0, 0} {
		t.Fatalf("col = %v", col)
	}

	_, gained = b.Move(Down)
	if gained != 0 {
		t.Fatalf("down gained = %d, want 0 (should just slide)", gained)
	}
	for r := 0; r < Size; r++ {
		col[r] = b.At(r, 0)
	}
	if col != [Size]int{0, 0, 4, 8} {
		t.Fatalf("col after down = %v", col)
	}
}

func TestMoveReportsNoChangeWhenBlocked(t *testing.T) {
	b := board([Size][Size]int{
		{2, 4, 8, 16},
		{4, 8, 16, 32},
		{8, 16, 32, 64},
		{16, 32, 64, 128},
	})
	for _, d := range []Dir{Left, Right, Up, Down} {
		if changed, gained := b.Move(d); changed || gained != 0 {
			t.Fatalf("dir %v reported changed=%v gained=%d on a locked board", d, changed, gained)
		}
	}
	if b.CanMove() {
		t.Fatal("CanMove = true on a locked board")
	}
}

func TestCanMoveWithEmptyCell(t *testing.T) {
	b := board([Size][Size]int{
		{2, 4, 8, 16},
		{4, 8, 16, 32},
		{8, 16, 32, 64},
		{16, 32, 64, 0},
	})
	if !b.CanMove() {
		t.Fatal("CanMove = false with an empty cell")
	}
}

func TestCanMoveWithAdjacentPair(t *testing.T) {
	b := board([Size][Size]int{
		{2, 4, 8, 16},
		{4, 8, 16, 32},
		{8, 16, 32, 64},
		{16, 32, 64, 64},
	})
	if !b.CanMove() {
		t.Fatal("CanMove = false with an adjacent equal pair")
	}
}

func TestSpawnGoesToEmptyCellAndIsTwoOrFour(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	b := board([Size][Size]int{
		{2, 4, 8, 16},
		{4, 8, 16, 32},
		{8, 16, 32, 64},
		{16, 32, 64, 0},
	})
	if !b.Spawn(rng) {
		t.Fatal("Spawn returned false with one empty cell")
	}
	if v := b.At(3, 3); v != 2 && v != 4 {
		t.Fatalf("spawned value = %d, want 2 or 4", v)
	}
	if b.Spawn(rng) {
		t.Fatal("Spawn returned true on a full board")
	}
}

func TestSpawnDistribution(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	fours := 0
	const n = 5000
	for i := 0; i < n; i++ {
		b := &Board{}
		b.Spawn(rng)
		for r := 0; r < Size; r++ {
			for c := 0; c < Size; c++ {
				if b.At(r, c) == 4 {
					fours++
				}
			}
		}
	}
	got := float64(fours) / n
	if got < 0.05 || got > 0.15 {
		t.Fatalf("4-tile rate = %.3f, want ~0.10", got)
	}
}

func TestResetSeedsTwoTiles(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	b := &Board{}
	b.Reset(rng)
	if n := len(b.Empty()); n != Size*Size-2 {
		t.Fatalf("empty cells = %d, want %d", n, Size*Size-2)
	}
}

// TestRandomGames checks the invariants under play, which is what catches the
// merge bugs the fixed cases miss.
func TestRandomGames(t *testing.T) {
	rng := rand.New(rand.NewSource(2024))

	for game := 0; game < 200; game++ {
		b := &Board{}
		b.Reset(rng)
		moves := 0

		for b.CanMove() && moves < 5000 {
			before := b.Sum()
			dir := Dir(rng.Intn(4))
			changed, gained := b.Move(dir)

			// Tile values stay legal.
			for r := 0; r < Size; r++ {
				for c := 0; c < Size; c++ {
					v := b.At(r, c)
					if v != 0 && (v < 2 || v&(v-1) != 0) {
						t.Fatalf("illegal tile value %d at %d,%d", v, r, c)
					}
				}
			}

			if gained%4 != 0 || gained < 0 {
				t.Fatalf("gained = %d is not a multiple of 4", gained)
			}

			// A move never changes the total: slides move tiles, merges keep
			// their sum (2+2 -> 4). Only a spawn may add tiles.
			if b.Sum() != before {
				t.Fatalf("move changed the sum: %d -> %d (gained %d)", before, b.Sum(), gained)
			}

			if changed {
				b.Spawn(rng)
				if delta := b.Sum() - before; delta != 2 && delta != 4 {
					t.Fatalf("spawn added %d, want 2 or 4", delta)
				}
			}

			moves++
		}

		if b.CanMove() {
			t.Fatalf("loop ended while the board could still move")
		}
		if b.Max() < 2 {
			t.Fatalf("terminal board has no tiles")
		}
	}
}
