import { playRequest } from './match-api.js';

const names = { rapid: 'Rapid', blitz: 'Blitz' };
const playUrl = id => './play.html?rated=1&game=' + encodeURIComponent(id);
const find = id => document.getElementById(id);

export function setupLobby() {
  const form = find('account-form');
  const controls = find('rated-controls');
  const lobby = find('rated-lobby');
  const error = find('lobby-error');
  let profile;
  let busy = false;
  let finding = false;
  lobby.hidden = false;

  function render() {
    form.hidden = Boolean(profile);
    controls.hidden = !profile;
    find('create').disabled = Boolean(profile?.queued);
    if (!profile) {
      find('lobby-status').textContent = '';
      return;
    }
    find('rating-heading').textContent = profile.name + '’s ratings';
    const summary = document.createElement('ul');
    for (const [control, rating] of Object.entries(profile.rating)) {
      const row = document.createElement('li');
      row.textContent = `${names[control]} ${rating.current} · Peak ${rating.peak} · ${rating.wins}W / ${rating.draws}D / ${rating.losses}L`;
      summary.append(row);
    }
    find('rating-summary').replaceChildren(summary);
    const list = document.createElement('ol');
    for (const match of profile.history) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      const delta = match.after - match.before;
      link.href = './index.html?review=' + encodeURIComponent(match.id);
      link.textContent = `${names[match.control]} · ${match.result} · ${match.after} (${delta > 0 ? '+' : ''}${delta})`;
      link.className = 'nav-link';
      row.append(link);
      list.append(row);
    }
    const history = find('rating-history');
    history.replaceChildren(list);
    if (!profile.history.length) history.textContent = 'Your completed rated games will appear here.';
    find('cancel-queue').hidden = !profile.queued;
    for (const button of controls.querySelectorAll('[data-control]')) button.hidden = Boolean(profile.queued || profile.active);
    find('resume-match').hidden = !profile.active;
    if (profile.active) find('resume-match').href = playUrl(profile.active);
    find('lobby-status').textContent = profile.queued ? `Searching for a ${names[profile.queued]} game…` : '';
  }

  async function update(path, body, enter = false) {
    if (busy || lobby.hidden) return;
    busy = true;
    error.textContent = '';
    try {
      profile = await playRequest(path, body);
      if (profile?.active && (finding || enter)) {
        location.assign(playUrl(profile.active));
        return;
      }
      finding = Boolean(profile?.queued);
      render();
    } catch (failure) {
      if (path === 'queue' && failure.status === 401) {
        profile = null;
        finding = false;
        render();
      }
      error.textContent = failure.message;
    } finally {
      busy = false;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = event.submitter?.value === 'register' ? 'register' : 'login';
    void update('account/' + action, { name: values.get('name'), password: values.get('password') });
    form.elements.password.value = '';
  };
  for (const button of controls.querySelectorAll('[data-control]')) {
    button.onclick = () => update('queue', { control: button.value }, true);
  }
  find('cancel-queue').onclick = () => update('queue', { cancel: true });
  find('logout').onclick = async () => {
    await update('account/logout', {});
    if (!profile) find('lobby-status').textContent = '';
  };
  render();
  void update('account');
  setInterval(() => { if (finding) void update('queue'); }, 1600);
}
