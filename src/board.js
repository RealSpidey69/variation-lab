const pieces = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
export function button(label, action) {
  const element = document.createElement('button');
  element.textContent = label;
  element.onclick = action;
  return element;
}

export function renderBoard(element, { board, legal, flipped, selected, last, onSquare, disabled = false, decorative = false }) {
  const grid = board.board();
  const order = Array.from({ length: 64 }, (_, index) => flipped ? 63 - index : index);
  const targets = new Set(legal.filter(move => move.from === selected).map(move => move.to));
  const squares = order.map((index, displayIndex) => {
    const file = index % 8;
    const rank = Math.floor(index / 8);
    const square = 'abcdefgh'[file] + (8 - rank);
    const piece = grid[rank][file];
    const label = piece ? pieces[piece.type] : '';
    const cell = decorative ? document.createElement('span') : button(label, () => onSquare(square, piece));
    if (decorative) cell.textContent = label;
    else cell.disabled = disabled;
    cell.className = `square ${(rank + file) % 2 ? 'dark' : 'light'} ${piece?.color === 'w' ? 'white-piece' : 'black-piece'}`;
    cell.classList.toggle('selected', selected === square);
    cell.classList.toggle('target', targets.has(square));
    cell.classList.toggle('last', last?.from === square || last?.to === square);
    if (decorative) return cell;
    cell.dataset.square = square;
    cell.setAttribute('aria-label', piece ? `${square}, ${piece.color === 'w' ? 'white' : 'black'} ${names[piece.type]}` : square);
    const coordinate = document.createElement('small');
    coordinate.textContent = (displayIndex % 8 === 0 ? square[1] : '') + (displayIndex >= 56 ? square[0] : '');
    cell.append(coordinate);
    return cell;
  });
  element.replaceChildren(...squares);
}
