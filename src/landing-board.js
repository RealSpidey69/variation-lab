import { Chess } from 'chess.js';
import { button, renderBoard } from './board.js';

const opening = '1. e4 e5 2. Nf3 Nc6 3. Bb5';

export function setupPracticeBoard() {
  const element = document.getElementById('feature-board');
  const status = document.getElementById('feature-status');
  const promotion = document.getElementById('feature-promotion');
  const reset = document.getElementById('feature-reset');
  const board = new Chess();
  let selected;
  let last;

  function play(move) {
    last = board.move(move);
    selected = undefined;
    render(last.to);
  }

  function render(focus) {
    promotion.hidden = true;
    promotion.replaceChildren();
    const ended = board.isGameOver();
    const legal = ended ? [] : board.moves({ verbose: true });
    renderBoard(element, {
      board, legal, flipped: false, selected, last, disabled: ended,
      onSquare(square, piece) {
        const moves = legal.filter(move => move.from === selected && move.to === square);
        if (moves.length === 1) return play(moves[0]);
        if (moves.length > 1) {
          promotion.replaceChildren(...moves.map(move => button(move.san, () => play(move))));
          promotion.hidden = false;
          promotion.firstElementChild.focus();
          return;
        }
        selected = piece?.color === board.turn() && selected !== square ? square : undefined;
        render(square);
      },
    });
    const side = board.turn() === 'w' ? 'White' : 'Black';
    status.textContent = board.isCheckmate() ? `${side} is checkmated` :
      ended ? 'Draw' : `${side} to move${board.isCheck() ? ' · check' : ''}`;
    reset.disabled = !last && !selected;
    if (focus && !ended) element.querySelector(`[data-square="${focus}"]`).focus();
    else if (ended) reset.focus();
  }

  reset.onclick = () => {
    board.loadPgn(opening);
    selected = undefined;
    last = undefined;
    render('a6');
  };
  board.loadPgn(opening);
  render();
}
