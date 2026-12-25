'use strict';
window.IronTaleWellness = (() => {
  let version = 0;
  function clear() {
    version++;
    document.getElementById('wellnessPanel')?.remove();
  }
  async function mount(db, userId) {
    clear();
    const ticket = version;
    const host = document.getElementById('trainingWellness');
    if (!host || !userId) return;
    const panel = document.createElement('section');
    panel.id = 'wellnessPanel';
    panel.className = 'panel';
    panel.innerHTML = `
      <h2>Healthy progression</h2>
      <p class="muted">Your health matters more than your character's XP. Rest whenever you need to.</p>
      <div class="callout">
        <strong>Training principles</strong>
        <p>No mandatory daily workouts or penalties for rest days. No extra rewards for excessive exercise. Never train through pain or illness.</p>
      </div>
      <div class="entry"><strong>Recovery mode</strong><p id="wellnessState">Loading recovery settings...</p></div>
      <button id="wellnessToggle" type="button" class="primary" disabled>Loading...</button>
      <p class="small">Recovery mode pauses fitness rewards without removing existing XP or character progress. Rest for as long as you need.</p>
      <div class="entry"><strong>Fitness rewards</strong><p id="fitnessState">Checking availability...</p></div>
      <div id="wellnessStatus" class="status" role="status" aria-live="polite"></div>
      <p class="small">Game reward limits are safeguards, not exercise targets. Exercise is optional.</p>`;
    host.append(panel);
    const state = panel.querySelector('#wellnessState');
    const toggle = panel.querySelector('#wellnessToggle');
    const fitness = panel.querySelector('#fitnessState');
    const status = panel.querySelector('#wellnessStatus');
    let paused = false;
    const current = () => ticket === version && panel.isConnected;
    function render(data) {
      if (!current()) return;
      if (!data || typeof data.recovery_mode !== 'boolean' || typeof data.fitness_rewards_enabled !== 'boolean') throw new Error('Invalid wellness settings');
      paused = data.recovery_mode;
      state.textContent = paused ? 'Recovery mode is active. Take your time.' : 'Recovery mode is available whenever needed.';
      state.style.color = paused ? 'var(--green)' : 'var(--muted)';
      toggle.textContent = paused ? 'End recovery mode' : 'Activate recovery mode';
      fitness.textContent = data.fitness_rewards_enabled ? 'Server reward flag enabled; this web app does not import workouts.' : 'Fitness rewards are not enabled.';
      toggle.disabled = false;
    }
    try {
      const result = await db.rpc('get_irontale_wellness');
      if (result.error) throw result.error;
      render(result.data);
    } catch {
      if (!current()) return;
      state.textContent = 'Recovery settings unavailable.';
      fitness.textContent = 'Availability unknown.';
      toggle.textContent = 'Unavailable';
      status.textContent = 'Could not load settings. Refresh character data to retry.';
      status.className = 'status error';
      return;
    }
    toggle.addEventListener('click', async () => {
      if (!current() || toggle.disabled) return;
      toggle.disabled = true;
      status.textContent = '';
      try {
        const result = await db.rpc('set_irontale_recovery', {p_pause: !paused});
        if (result.error) throw result.error;
        if (!current()) return;
        render(result.data);
        status.textContent = paused ? 'Recovery activated. Your progress is safe.' : 'Recovery ended. Exercise remains optional.';
        status.className = 'status success';
        window.IronTalePanels?.invalidateStudy();
      } catch {
        if (!current()) return;
        status.textContent = 'Could not confirm recovery setting. Refresh character data to check.';
        status.className = 'status error';
        toggle.disabled = true;
      }
    });
  }
  return {mount,clear};
})();
