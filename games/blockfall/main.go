// 2048 — a small Go/Ebiten game that cross-compiles to a single Windows .exe
// from Linux with CGO_ENABLED=0 (Ebiten is pure Go on Windows).
package main

import (
	"bytes"
	"fmt"
	"image/color"
	"log"
	"math/rand"
	"os"
	"path/filepath"
	"strconv"

	"github.com/hajimehoshi/ebiten/v2"
	"github.com/hajimehoshi/ebiten/v2/inpututil"
	"github.com/hajimehoshi/ebiten/v2/text/v2"
	"github.com/hajimehoshi/ebiten/v2/vector"
	"golang.org/x/image/font/gofont/gobold"

	"blockfall/internal/game"
)

const (
	margin   = 20
	headerH  = 104
	boardW   = 480
	winW     = boardW + margin*2
	winH     = headerH + boardW + margin
	gap      = 12
	tileSize = (boardW - gap*(game.Size+1)) / game.Size
)

var (
	colBG      = color.RGBA{0xfa, 0xf8, 0xef, 0xff}
	colBoard   = color.RGBA{0xbb, 0xad, 0xa0, 0xff}
	colCell    = color.RGBA{0xcd, 0xc1, 0xb4, 0xff}
	colInk     = color.RGBA{0x77, 0x6e, 0x65, 0xff}
	colInkSoft = color.RGBA{0x8f, 0x86, 0x7c, 0xff}
	colWhite   = color.RGBA{0xff, 0xff, 0xff, 0xff}
	colBtn     = color.RGBA{0x8f, 0x7a, 0x66, 0xff}
)

type Game struct {
	board game.Board
	score int
	best  int
	rng   *rand.Rand
	over  bool

	// one-step undo
	prev      [game.Size][game.Size]int
	prevScore int
	canUndo   bool

	face *text.GoTextFaceSource
}

func NewGame() *Game {
	g := &Game{
		rng:  rand.New(rand.NewSource(rand.Int63())),
		best: loadBest(),
	}
	src, err := text.NewGoTextFaceSource(bytes.NewReader(gobold.TTF))
	if err != nil {
		log.Fatal(err)
	}
	g.face = src
	g.newRound()
	return g
}

func (g *Game) newRound() {
	g.board.Reset(g.rng)
	g.score = 0
	g.over = false
	g.canUndo = false
}

func (g *Game) faceOf(size float64) text.Face {
	return &text.GoTextFace{Source: g.face, Size: size}
}

// ---- update ---------------------------------------------------------------

func (g *Game) Update() error {
	if inpututil.IsKeyJustPressed(ebiten.KeyEscape) {
		return ebiten.Termination
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyR) {
		g.newRound()
		return nil
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyU) && g.canUndo && !g.over {
		g.board.Load(g.prev)
		g.score = g.prevScore
		g.canUndo = false
		return nil
	}
	if g.over {
		return nil
	}

	var dir game.Dir
	pressed := false
	switch {
	case inpututil.IsKeyJustPressed(ebiten.KeyArrowLeft), inpututil.IsKeyJustPressed(ebiten.KeyA):
		dir, pressed = game.Left, true
	case inpututil.IsKeyJustPressed(ebiten.KeyArrowRight), inpututil.IsKeyJustPressed(ebiten.KeyD):
		dir, pressed = game.Right, true
	case inpututil.IsKeyJustPressed(ebiten.KeyArrowUp), inpututil.IsKeyJustPressed(ebiten.KeyW):
		dir, pressed = game.Up, true
	case inpututil.IsKeyJustPressed(ebiten.KeyArrowDown), inpututil.IsKeyJustPressed(ebiten.KeyS):
		dir, pressed = game.Down, true
	}
	if !pressed {
		return nil
	}

	snapshot := g.board.Snapshot()
	snapshotScore := g.score

	changed, gained := g.board.Move(dir)
	if !changed {
		return nil // no spawn on a no-op, or the board would drift
	}

	g.prev, g.prevScore, g.canUndo = snapshot, snapshotScore, true
	g.score += gained
	if g.score > g.best {
		g.best = g.score
		saveBest(g.best)
	}

	g.board.Spawn(g.rng)
	if !g.board.CanMove() {
		g.over = true
	}
	return nil
}

// ---- draw -----------------------------------------------------------------

func (g *Game) Draw(screen *ebiten.Image) {
	screen.Fill(colBG)

	// header
	g.drawText(screen, "2048", margin, 34, 40, colInk)
	g.drawText(screen, "arrows / WASD  ·  R new  ·  U undo  ·  Esc quit",
		margin, 78, 12, colInkSoft)

	g.scoreBox(screen, winW-margin-150, 18, "SCORE", g.score)
	g.scoreBox(screen, winW-margin-75, 18, "BEST", g.best)

	// board
	boardY := float32(headerH)
	vector.DrawFilledRect(screen, margin, boardY, boardW, boardW, colBoard, false)

	for r := 0; r < game.Size; r++ {
		for c := 0; c < game.Size; c++ {
			x := float32(margin + gap + c*(tileSize+gap))
			y := boardY + gap + float32(r*(tileSize+gap))
			vector.DrawFilledRect(screen, x, y, tileSize, tileSize, colCell, false)

			v := g.board.At(r, c)
			if v == 0 {
				continue
			}
			vector.DrawFilledRect(screen, x, y, tileSize, tileSize, tileColor(v), false)
			size := tileFontSize(v)
			g.drawTextCenter(screen, strconv.Itoa(v), x+tileSize/2, y+tileSize/2, size, tileInk(v))
		}
	}

	if g.over {
		// Dark scrim, not a cream one: tiles are cream, so a light overlay
		// washes them into the background and the final board disappears.
		vector.DrawFilledRect(screen, margin, boardY, boardW, boardW,
			color.RGBA{0x3a, 0x33, 0x2c, 0x8c}, false)
		g.drawTextCenter(screen, "No moves left", margin+boardW/2, boardY+boardW/2-26, 34, colWhite)
		g.drawTextCenter(screen, fmt.Sprintf("score %d", g.score),
			margin+boardW/2, boardY+boardW/2+12, 20, color.RGBA{0xf6, 0xef, 0xe6, 0xff})
		g.drawTextCenter(screen, "R to play again", margin+boardW/2, boardY+boardW/2+44, 16,
			color.RGBA{0xd9, 0xcf, 0xc4, 0xff})
	}
}

func (g *Game) scoreBox(screen *ebiten.Image, x, y float32, label string, value int) {
	const w, h = 68, 62
	vector.DrawFilledRect(screen, x, y, w, h, colBtn, false)
	g.drawTextCenter(screen, label, x+w/2, y+16, 11, color.RGBA{0xee, 0xe4, 0xda, 0xff})
	g.drawTextCenter(screen, strconv.Itoa(value), x+w/2, y+40, 20, colWhite)
}

func (g *Game) drawText(dst *ebiten.Image, s string, x, y, size float64, clr color.Color) {
	face := g.faceOf(size)
	op := &text.DrawOptions{}
	op.GeoM.Translate(x, y)
	op.ColorScale.ScaleWithColor(clr)
	text.Draw(dst, s, face, op)
}

// drawTextCenter centres text on (cx, cy) using the measured width and the
// font's ascent, so labels stay put as numbers grow.
func (g *Game) drawTextCenter(dst *ebiten.Image, s string, cx, cy float32, size float64, clr color.Color) {
	face := g.faceOf(size)
	w, h := text.Measure(s, face, 0)
	op := &text.DrawOptions{}
	op.GeoM.Translate(float64(cx)-w/2, float64(cy)-h/2)
	op.ColorScale.ScaleWithColor(clr)
	text.Draw(dst, s, face, op)
}

func tileFontSize(v int) float64 {
	switch {
	case v < 100:
		return 46
	case v < 1000:
		return 38
	case v < 10000:
		return 30
	default:
		return 24
	}
}

func tileColor(v int) color.RGBA {
	switch v {
	case 2:
		return color.RGBA{0xee, 0xe4, 0xda, 0xff}
	case 4:
		return color.RGBA{0xed, 0xe0, 0xc8, 0xff}
	case 8:
		return color.RGBA{0xf2, 0xb1, 0x79, 0xff}
	case 16:
		return color.RGBA{0xf5, 0x95, 0x63, 0xff}
	case 32:
		return color.RGBA{0xf6, 0x7c, 0x5f, 0xff}
	case 64:
		return color.RGBA{0xf6, 0x5e, 0x3b, 0xff}
	case 128:
		return color.RGBA{0xed, 0xcf, 0x72, 0xff}
	case 256:
		return color.RGBA{0xed, 0xcc, 0x61, 0xff}
	case 512:
		return color.RGBA{0xed, 0xc8, 0x50, 0xff}
	case 1024:
		return color.RGBA{0xed, 0xc5, 0x3f, 0xff}
	default:
		return color.RGBA{0xed, 0xc2, 0x2e, 0xff}
	}
}

func tileInk(v int) color.RGBA {
	if v <= 4 {
		return colInk
	}
	return colWhite
}

// ---- layout / entry point --------------------------------------------------

func (g *Game) Layout(outsideWidth, outsideHeight int) (int, int) { return winW, winH }

func bestPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "blockfall-2048", "best.txt")
}

func loadBest() int {
	p := bestPath()
	if p == "" {
		return 0
	}
	b, err := os.ReadFile(p)
	if err != nil {
		return 0
	}
	n, err := strconv.Atoi(string(bytes.TrimSpace(b)))
	if err != nil {
		return 0
	}
	return n
}

func saveBest(n int) {
	p := bestPath()
	if p == "" {
		return
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return
	}
	_ = os.WriteFile(p, []byte(strconv.Itoa(n)), 0o644)
}

func main() {
	ebiten.SetWindowSize(winW, winH)
	ebiten.SetWindowTitle(fmt.Sprintf("2048 — Go (%dx%d)", winW, winH))
	ebiten.SetWindowResizingMode(ebiten.WindowResizingModeDisabled)
	if err := ebiten.RunGame(NewGame()); err != nil && err != ebiten.Termination {
		log.Fatal(err)
	}
}
