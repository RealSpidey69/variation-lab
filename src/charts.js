const namespace = 'http://www.w3.org/2000/svg';

export function showChart(target, values, label, floor, ceiling) {
  target.replaceChildren();
  if (values.length < 2) return;
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 480 96');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.classList.add('trend-chart');
  const line = document.createElementNS(namespace, 'polyline');
  line.setAttribute('points', values.map((value, index) => {
    const x = index * 464 / (values.length - 1) + 8;
    const y = 88 - (value - floor) * 80 / Math.max(1, ceiling - floor);
    return x + ',' + y;
  }).join(' '));
  svg.append(line);
  target.append(svg);
}
